---
id: gap-ac1098-mirror-criterion-vs-draft-declaration-boundary
title: AC-1098 的判据（每一条 supersede 声明都必须两向镜像）与 store 的边界（draft 声明不得镜像
  superseded-by）互相矛盾 ⇒ 任一 draft superseder 存续期间判据必红（镜像机件落地后 3/3
  次红都是这一形态），人裁四选一；并记录上一次修复的承载机件 2dcfa9c49 从未进 develop
status: needs-human
labels:
  - gap
  - defect
  - meta-human-call
  - goal-store
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1098
---
**PARKED**（2026-12-30，AC-1098 achieved-but-red 轮次机械立案；等人工裁定，见 `## Finding`）。行首 PARKED 是机械停放信号——`ready-pool-check.isParked` 据此把本任务排除出待派池。本任务的 AC 结构性只能由人勾（执行者不得代裁，见下文「为什么机器不能自决」），放进派发池只会每轮空烧一个 worker 会话。⛔ 本标记不表示任何人已作出裁定。

## Unpark

- **unpark 检查（只读、可直接跑）**：`grep -q '^## 人的裁定' tasks/gap-ac1098-mirror-criterion-vs-draft-declaration-boundary.md && echo ruled` —— 输出 `ruled` 即表示裁定已写进本任务体的 `## 人的裁定` 段；届时删掉上面的 PARKED 行并按 `## AC` 处置。

## Finding

**本轮实测**（canonical store `/data/home/yale/work/quay/goals`，2026-12-29T18:54Z，逐字跑 AC-1098 的 criterion）：

```text
{"records":430,"declarations":42,"oneWay":0}
EXIT=0
```

同一 round 的 gate 在 18:53:13Z 读到的是红（`.quay/gate-events.jsonl`）：

```text
item_id=AC-1098 verdict=fail
acceptance failed (exit 1) — UNMET: 1 one-way supersede declaration(s):
  AC-1110 supersedes AC-1059 but AC-1059.superseded-by omits AC-1110
```

**红→绿之间发生了什么（全部有提交时刻为证，⛔ 不靠回忆）**：

- `6150762ad`（18:24:04Z）`goals: AC-1110 create` —— AC-1110 以 `status: draft` 落盘，**同时**带 `supersedes: [AC-1059]`；此刻 AC-1059 仍是 `status: achieved` 且**没有** `superseded-by`。
- 18:32:30Z / 18:37:51Z / 18:53:13Z 三轮 gate 读到的都是这同一条单向声明（共 4 行 gate 事件）。
- `0403b4133`（18:54:03Z）AC-1059 `status achieved→superseded`（镜像落盘），紧接 `daeea4072`（18:54:04Z）AC-1110 `draft→active`（`goals/AC-1110-*.md` 的 `statusLog` 记 `2026-12-29T18:54:03.154Z triage: activate`）。

⇒ 单向窗口 = **约 30 分钟**。它不是缺陷，而是**被测试钉死的设计**（下一条）。

**为什么这是设计而不是 bug**：

- `packages/quay/src/core/goal-store-supersede.ts:207-233` 的 `disposeDeclaredSupersedes` 只在 `status === "active" || status === "achieved"` 时 `flipRecord`（一次写入同时落 `status` + `superseded-by`）；draft 声明者按设计**不处置任何东西**。调用点 `packages/quay/src/core/goal-store.ts:1297` 的注释逐字写着：`a draft declaration still disposes NOTHING — the meta-driver's proposal surface depends on it`。
- `packages/quay/test/goal-store.test.mjs:2518` 逐字断言：`assert.deepEqual(s.get("AC-911").supersededBy ?? [], [], "draft 提案也不得镜像 superseded-by")`。同文件 `:2510` 的测试名即「a DRAFT declaration disposes nothing」。

**⇒ 冲突本身**：AC-1098 的 `expect` 是「Exit 0 only when **every** supersedes / superseded-by declaration in the canonical goals/ store is mirrored on both records」（**无 status 限定**），而 store 规定 draft 声明**必须**单向。**任一 draft superseder 存续多久，这条判据就红多久**；而 AC-1098 是 `achieved`、所属 GOAL-926 仍 `active` ⇒ goal driver 每轮重派、没有任何 todo/ready/needs-human 任务承接。

**发生率（硬规则 12：先给数，再谈前置）**：`.quay/gate-events.jsonl` 里 `one-way supersede` 共 **252** 行（item AC-1058 = 235 行，item AC-1098 = 17 行）。镜像机件抽取提交 `b1c50d6f5`（2026-12-26T17:59:53+08:00 = 09:59:53Z）**之后**出现的去重实例共 **3 对，3/3 都是「声明者当时是 draft」这一形态**：

| 单向声明 | 首/末 gate 事件（UTC） | 声明者当时状态 | 镜像何时落盘 |
|---|---|---|---|
| AC-1073 supersedes AC-1071 | 2026-12-26T17:28:00Z .. 17:28:00Z | draft | AC-1073 于 17:51:14Z `triage: activate` ⇒ 窗口 ~23 min |
| AC-1097 supersedes AC-1074 | 2026-12-28T19:17:13Z .. 22:18:57Z | draft | AC-1097 于 22:34:49Z `triage: activate` ⇒ 窗口 ~3.3 h |
| AC-1110 supersedes AC-1059 | 2026-12-29T18:32:30Z .. 18:53:13Z | draft | AC-1110 于 18:54:03Z `triage: activate` ⇒ 窗口 ~30 min |

更早的 7 对（AC-950 / AC-978 / AC-979 / AC-1024 / AC-1044 / AC-1050 / AC-1063，全部 ≤ 2026-12-26T06:22Z）**先于** `b1c50d6f5`，属于镜像机件落地前的历史，不计入本节形态统计。

**为什么机器不能自决（四个选项，每一个都有既存立场为之背书）**：

- **(A) 判据按「声明者在 force」收窄** —— 那是重锚/放松判据本身，而 `expect` 逐字写的是 every declaration；执行者不得单方面做，本任务不代裁。
- **(B) store 对 draft 声明也写镜像** —— 推翻 `goal-store.test.mjs:2518` 与被 meta-driver 提案面显式依赖的边界；代价是**被弃置的提案会在一条生效记录上留下永久 `superseded-by`**（正是 AC-1074/AC-1097 那次人裁要处理的状态）。
- **(C) 退役 / 重写 AC-1098 的判据** —— AC-1098 的 `origin` 已逐字写明「retiring AC-1058 remains a human decision, not something this proposal performs」；同一条纪律对 AC-1098 自身同样成立。
- **(D) 提案面不写 `supersedes`、把声明留在正文，激活时才写进 frontmatter** —— 不动 store 语义也不动判据，但 meta-driver 的提案就不再自带声明（丢掉「提案即声明」这条被显式依赖的性质）。

**若机器自行选错，什么难以撤销**：A/C 会改写一条 `achieved` AC 的判据——项目把 achieved 记录当作「已确立之事」的证据；B 会在生效记录上留下无法自动分辨「提案已弃置」的字段。三种都要靠 goal store 的 `statusLog`/history 反推清理，不是重跑一次检查就能退掉的。

**上一次修复为什么没保住（本 AC 的 done 任务）**：`tasks/gap-ac1098-supersede-mirror-judge-committed-carrier.md`（`status: done`）声称新增 `plugin/scripts/supersede-mirror-check.ts` + `plugin/test/supersede-mirror-carrier.test.mjs` + catalog 注册 + 判据重锚。**今天在 develop 上一条都不存在**：

```text
git cat-file -e develop:plugin/scripts/supersede-mirror-check.ts            → fatal: does not exist
git cat-file -e develop:plugin/test/supersede-mirror-carrier.test.mjs       → fatal: does not exist
grep -c 'supersede-mirror-check' plugin/scripts/capability-catalog-declarations.json → 0
grep -c 'supersede-mirror-check.ts' goals/AC-1098-*.md                       → 0
```

工作**确实被写过**：`git log --all` 有 `2dcfa9c49`（392 行脚本 + 242 行测试 + catalog 条目，2026-12-29T05:03:57+08:00），但它今天只活在 `goal/GOAL-926` 与 `task/gap-ac1036-cas-classification-precedence-bivalent-arms` 两条分支上；`git merge-base --is-ancestor 2dcfa9c49 develop` = **NO**，原任务分支已被 reap。⇒ 那个 `done` 来自任务分支上的提交，不是 develop 上的产物（**merge ≠ done**），所以「退役那条记录会静默消音这条规则」在 develop 上**今天仍然成立**——这正是 AC-1098 标题所禁止的那件事。

**互相矛盾的既有立场（逐字，均已机械核对确在对应文件里）**：
- `goals/AC-1098-the-two-way-supersede-mirroring-judge-must-be-carried-by-an.md`：`Exit 0 only when every supersedes / superseded-by declaration in the canonical goals/ store is mirrored on both records`
- `packages/quay/test/goal-store.test.mjs:2518`：`"draft 提案也不得镜像 superseded-by"`

<!-- dedup-ref -->
相邻机制（不是重复，逐条核对过）：`gap-meta-call-ac-1097-s-premise-expired-after-the-reco`（`needs-human`，`goal_ac: AC-1097`）裁的是**那一条声明**（AC-1074 的去留），本任务裁的是**判据与 store 边界这条一般性冲突**，AC-1097 只是 3 个实例之一，且该实例已被 goal-driver triage 激活、镜像已落盘。`gap-goal-supersede-mirror-and-gate-population`（done）建的是写面镜像与人口过滤；`gap-ac1058-criterion-key-mismatch-and-ac-supersede-mirror-unwritten`（done）修的是旧判据读错键；两者都不回答「draft 声明该不该算违规」。`gap-ac1098-supersede-mirror-judge-committed-carrier`（done）是本 AC 的上一次尝试，产物未到 develop（见上）。`grep -l 'goal_ac: AC-1098' tasks/*.md` 在立案前 = **1**（只有那个 done 任务）；`node --experimental-strip-types plugin/scripts/task-granularity-advice.ts --touches <本任务 Touches> --json` 返回 `peers: []`、`mentions: []`，故分立案而非并入。

## AC

- [ ] 人在 (A) 判据按 force 收窄 / (B) store 对 draft 也镜像 / (C) 退役或重写 AC-1098 / (D) 提案面延后声明 四者中作出选择，并把选择与理由逐字写进本任务体的 `## 人的裁定` 段 —— 该行只能由人写入，执行者不得代裁（待外部）
- [ ] 依裁定产生的落地工作已立案或已落地：把 `2dcfa9c49` 的承载机件落到 develop（`git cat-file -e develop:plugin/scripts/supersede-mirror-check.ts` 退出 0），或按裁定改变其语义；⛔ 不以「已回答」本身充当完成 —— 该行在裁定写出前不可执行（待外部）
- [ ] 复跑 AC-1098 criterion，并在**存在一条 draft superseder 的窗口内**取一次读数（构造 `status: draft` + `supersedes: [X]` 的记录，或引用一个真实窗口），证明该窗口不再红；若裁定有意保留该窗口，则逐字写出「它仍会红且已被接受」及其理由（⛔ 不以「现在恰好是绿的」代替）

## DoD

- [ ] 裁定记录在可被后续读到的正本里（本任务体 `## 人的裁定`，或指向一条 DIR 并在此写一行指向它），⛔ 不只存在于本任务的对话中
- [ ] 冲突的一方已被就地更正：判据 / `packages/quay/test/goal-store.test.mjs:2518` 的边界断言 / AC-1098 记录本身，三处之一按裁定对齐，⛔ 不留着继续制造同一次红
- [ ] develop 上存在可运行的承载机件（`git show develop:plugin/scripts/supersede-mirror-check.ts | head -3` 有内容）且它至少被一次真实调用（贴命令与退出码），**或** AC-1098 已被 `superseded` 并按本仓库惯例写明理由

## Touches

- `goals/AC-1098-the-two-way-supersede-mirroring-judge-must-be-carried-by-an.md`
- `packages/quay/src/core/goal-store-supersede.ts`
- `packages/quay/test/goal-store.test.mjs`
- `plugin/scripts/supersede-mirror-check.ts`（new；现存于 `2dcfa9c49`，未进 develop）
- `plugin/test/supersede-mirror-carrier.test.mjs`（new；现存于 `2dcfa9c49`，未进 develop）
- `plugin/scripts/capability-catalog-declarations.json`
- `tasks/gap-ac1098-mirror-criterion-vs-draft-declaration-boundary.md`
