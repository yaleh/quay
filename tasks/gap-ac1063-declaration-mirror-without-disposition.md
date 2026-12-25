---
id: gap-ac1063-declaration-mirror-without-disposition
title: AC-1063 唯一剩余单向对 AC-1044→AC-1042 的镜像从未写出：上一轮把「写
  superseded-by」误当成「替人退役」交出去并仍翻 done ⇒ 本轮把声明镜像与处置在写面上拆开（status 字节不变）让判据真绿
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1063
---
**一句话**：AC-1063 的 criterion 在它自己被评分的那棵树（`/data/home/yale/work/quay-worktrees/goal-GOAL-926`，tree `d3911b00ed9371d29fdb7ffc2301fb18c942e85a` = `goal/GOAL-926` tip）上 exit 1，只点名一对：`AC-1044 supersedes AC-1042 but AC-1042.superseded-by omits it`。上一任务（`gap-ac1063-ac-supersede-mirror-not-in-evaluated-store`，`done`）把这一对判成「人的裁定」，把对应那条 AC 留空就翻了 done ⇒ 判据从未在任何根上绿过。本任务把**声明镜像**（`superseded-by` 键，记录「谁声明取代了我」）与**处置**（`status` 翻成 `superseded` = 退役）在写面上拆开：经 store 自己的写面只写镜像、`status` 逐字节不变，使 criterion 真绿。退役 AC-1042 仍是人的动作，本任务不做，也⛔不记为已做。

## Finding

### 一、本轮现场读数（判据在被 driver 评分的那棵树上为假，且不是陈旧树）

- 事件原文（`node packages/quay/bin/quay.js goal gate AC-1063 --root /data/home/yale/work/quay`，`2026-12-25T06:17:44.548Z`）：
  `"verdict":"fail","payload":{"reason":"acceptance failed (exit 1) — ONE-WAY(1): AC-1044 supersedes AC-1042 but AC-1042.superseded-by omits it","evaluationRoot":"/data/home/yale/work/quay-worktrees/goal-GOAL-926","treeSha":"d3911b00ed9371d29fdb7ffc2301fb18c942e85a"}`
- 该根上 `git rev-parse HEAD` = `a17caa7f704a36589a46a309dec3087d4d88d0b5`、`HEAD^{tree}` = `d3911b00…`（与事件 `treeSha` 逐字相同）、`git rev-list --count HEAD..goal/GOAL-926` = **0** ⇒ 这不是「判据 worktree 落后于 goal 分支 tip」那类陈旧读数，红是当前树的真实状态。
- 记录里的散文已比状态活得久：AC-1063 的 `expect` 写「because it exits 1 today (**10 truly one-way pairs**)」，而同一条命令今天只点名 **1** 对。本条只记录该差，⛔ 不改该记录的 `criterion` / `expect`（执行者不得松动判据的定义）。

### 二、为什么上一次修复没有生效（三层，彼此独立）

1. **done 只等于「合并过」，不等于「缺陷已从当前源里消失」。** `gap-ac1063-ac-supersede-mirror-not-in-evaluated-store` 的 `## AC` 里，最后一条（人保留的那一对接成书面裁定）至今**未勾**，它自己的 DoD 也写「本任务的最终绿只在裁定落笔后成立」——任务却被翻成 `done`。于是一个「done 载体 + 判据仍红」的组合没有任何机制接手。
2. **它把「写镜像」和「替人退役」当成同一件事，于是封掉了唯一还开着的机械边。** 该任务正文逐字写着 ⛔「不得为了转绿在 AC-1042 上『只写 `superseded-by` 而不动 `status`』」。剩下就只有「人裁定 retire 或 keep」一条路，而请求那道裁定的任务 `gap-ac1042-criterion-record-stale-and-supersession-unmirrored` 的顶层是 `goal_ac: AC-1042`（另一条 AC）⇒ 没有任何任务拥有「AC-1063 仍红」这件事本身。
3. **读数与它描述的载体脱节。** 见一末条：`expect` 的「10 对」是写它那天的数，今天的数是 1；散文不能当读数用（硬规则 4c）。

### 三、为什么这一对可以在【不退役 AC-1042】的前提下修好（三条读数 + 一次端到端预演）

**(a) 写面本来就是 patch 语义，`status` 可以省略。** `goal-store.ts` 的 `write()`：`const nextStatus = status ?? frontmatter.status ?? "draft"`（`:907`）⇒ 不传 `--status` 就不改状态；`if (supersededBy !== undefined) frontmatter["superseded-by"] = supersededBy;`（`:923`）⇒ 镜像键**独立**可写。CLI 面 `--superseded-by` 也早已存在（`:1912-1914`）。

**(b) `supersededBy` 是纯投影字段，没有任何「在效/退役」判定读它。** 在 `goal/GOAL-926` 上 `grep -rn 'supersededBy' packages/quay/src --include=*.ts | grep -v 'core/goal-store.ts'` 共 **18** 行，全部是投影 / 类型 / ADR-store / drift 枚举；`inForce = s === "active" || s === "achieved"`（`goal-store.ts:1577`）、`activeGoals()`（`goal-store-reads.ts:229`）、`isGoalAchieved()`（同文件 `:241`）**只按 `status`** 判。⇒ 写镜像不改变任何「这条 AC 还在不在效」的读数（硬规则 3b 要求的两态因此仍由 `status` 承载，不会同形）。

**(c) AC-1044 的 origin 只锁「退役 / 重新锚定」，不锁镜像。** 逐字：「`supersedes` declares the replacement only; retiring or re-anchoring AC-1042 remains a **human decision** and this writes nothing to it」。退役 = `status` 翻转；把 AC-1044 已经做出的**声明**记到目标记录上不是退役。⇒ 写镜像 = 忠实记录一个已经存在的声明；处置继续留人。

**端到端预演（本轮实做过，非推断）**：在 `/tmp` 的一次性 git workspace 上（`goals/` 为求值根的逐字节复制 + 真 `.quay/config.yml`，用的是 `goal/GOAL-926` 的 store 代码），

```
write: node --experimental-strip-types packages/quay/src/core/goal-store.ts write AC-1042 \
         --superseded-by AC-1044 --actor goal-cli --reason "…" --root <realpath>
  ⇒ WRITE_EXIT=0；投影 status:"achieved"、supersededBy:["AC-1044"]
  ⇒ 盘上 status: achieved（未变） + superseded-by:\n  - AC-1044
  ⇒ store 自己的提交：1cfc872 goals: AC-1042 field:superseded-by by cli:3481997
criterion 原样跑（cwd = 该 workspace）⇒ {"records":388,"oneWay":0}  EXIT=0
对照：同一份 goals/ 未写镜像时 ⇒ ONE-WAY(1): AC-1044 supersedes AC-1042 but AC-1042.superseded-by omits it  EXIT=1
```

⇒ 两个态都实际取到过（「能绿」不是断言，也不是夹具回声：`records:388` 是真实记录数）。

### 四、边界，以及本轮发现但不在本任务修的相邻缺陷

- **边界**：AC-1042 停在 `status: achieved`；AC-1044 的 `supersedes: [AC-1042]` 原样保留。本任务两个分支都不选。
- **发现的相邻缺陷（登记备查，⛔ 不在本任务修，也不写进 Touches）**：`--superseded-by` 对**不存在的记录**没有存在性校验——本轮实测同一 fixture 上 `write AC-1042 --superseded-by AC-9999` ⇒ **exit 0**，盘上老老实实写出 `superseded-by:\n  - AC-9999`。悬空镜像因此与正常镜像同形（硬规则 3b）；同族的 `assertSupersedeTargets` 只守 `supersedes` 那一半。要修就得动 `goal-store.ts`，而那正是 `gap-ac1042-criterion-record-stale-and-supersession-unmirrored` 的 Touches ⇒ 本轮只记录，另立时才动。
- **符号链接陷阱（影响 AC3 的拼写）**：`commitStoreWrite` 用 `git rev-parse --show-toplevel`（realpath）算相对路径，而 `--root` 是调用方的字面拼写；本机 `/home/yale` → `/data/home/yale`，用 `/home/yale/...` 拼 `--root` 会**写盘成功但提交失败**（只打印 `goal-store: commit of "X" failed … not on any branch's history`）。⇒ AC3 的 `--root` 必须用 realpath 拼写，并以下面的 `git log -1 -- goals/AC-1042-*.md` 出现 store 自己的提交行为验收。

<!-- dedup-ref -->
机制去重：`grep -rn '^goal_ac: *AC-1063' tasks/*.md` 唯一命中 `gap-ac1063-ac-supersede-mirror-not-in-evaluated-store`（`done`）——按本 skill 的 2a 分支，它是「上一次修复没生效」的证据，故另立而非重复。相邻但机制不同、不合并：`gap-ac1042-criterion-record-stale-and-supersession-unmirrored`（needs-human，`goal_ac: AC-1042`）裁的是 AC-1042 继续生效还是退役，本任务不选它任一分支；`gap-goal926-exit-named-acs-unattainable-pre-merge`（needs-human）只在正文里顺带提到 AC-1063，不承接它。`node --experimental-strip-types plugin/scripts/task-granularity-advice.ts --root /data/home/yale/work/quay --touches goals/AC-1042-an-active-goal-must-carry-at-least-one-enforceable-ac-every.md --touches packages/quay/test/goal-supersede-declaration-vs-disposition.test.mjs --json` ⇒ `peers: []`；同一输出的 `perFile` 显示该 goal 记录已被 27 个任务碰过（rework magnet）⇒ 本次改动必须是**最小的一块**：只加 `superseded-by:` 块，`status` 行零改动。

## AC

- [ ] **AC1（读数取自被判分的那棵树，且「散文过期」被点名）**：贴 AC-1063 最近一条 gate 事件的 `payload.evaluationRoot` / `payload.treeSha` / `payload.reason` 原文；在该根上贴 `git rev-parse HEAD`、`HEAD^{tree}`（必须与事件 `treeSha` 逐字相同）与 `git rev-list --count HEAD..goal/GOAL-926`（要求 0，证明不是陈旧评测树）；同一根上原样跑 criterion 贴出 stderr 那行 `ONE-WAY(1): AC-1044 supersedes AC-1042 but AC-1042.superseded-by omits it` 与 `EXIT=1`；并写明记录 `expect` 的「10 truly one-way pairs」与今天 1 对的差（⛔ 不改 `criterion` / `expect`）。
- [ ] **AC2（声明镜像与处置是两件事：正 / 负 / 两态三臂，用真实 .md 文件不是 mock）**：新增 `packages/quay/test/goal-supersede-declaration-vs-disposition.test.mjs`，在一次性 git store（真 `.quay/config.yml`、git init 后提交一次）上钉住：①正臂——`goal-store write <AC-target> --superseded-by <declarer>`（**不传** `--status`）⇒ 该记录 `superseded-by` 含 declarer 且 `status` 逐字节不变；②负臂——同一 store 里未被任何声明点名的记录**没有** `superseded-by` 键（⛔ 不是空数组、⛔ 不是 `undefined` 冒充「干净」）；③两态臂——把 AC-1063 的 criterion 对同一 store 原样执行：镜像在 ⇒ exit 0 且 stdout `{"records":N,"oneWay":0}`，删掉该块 ⇒ exit 1 且**只**点名该对。贴 `node --test packages/quay/test/goal-supersede-declaration-vs-disposition.test.mjs` 的 `tests / pass / fail` 三个数。
- [ ] **AC3（canonical 写面自己写出镜像，且处置字段零改动）**：在求值根上执行 `write`（`--root` 用 **realpath** 拼写），贴：命令、`WRITE_EXIT`、`goal-store.ts get AC-1042` 的 `status` / `supersededBy` 字段原文、盘上 `status:` 与 `superseded-by:` 两行、`git log --oneline -1 -- goals/AC-1042-*.md`（必须是 store 自己的提交行，含 `field:superseded-by`）、`git show <该提交> -- goals/AC-1042-*.md | grep -c '^[+-]status:'` = **0**（状态行零改动）、`git log -1 --format=%H -- goals/AC-1044-*.md` 与写前相同（声明原样保留）。
- [ ] **AC4（判据在求值根上真绿，且假态仍取得到）**：写后在同一根上跑 `goal gate AC-1063`，贴 `verdict: "pass"` 与新事件的 `payload.evaluationRoot` / `payload.treeSha`（`treeSha` 必须是写后那棵树）；再对 `goals/` 做逐字节副本、只删掉这一个 `superseded-by` 块，原样跑 criterion 贴出 `ONE-WAY(1)`（只点名该对）+ `EXIT=1`。两份读数一起，才证明「能绿能红」，⛔ 不是恒绿的自报。
- [ ] **AC5（修复有提交载体、且改动只有镜像块）**：把同一记录状态带到任务分支（`git merge goal/GOAL-926`，或用同一写面重做一次幂等写），贴 `git show HEAD:goals/AC-1042-*.md | grep -c '^superseded-by:'` ≥ 1、`git log --oneline -1 -- goals/AC-1042-*.md`、`git diff --stat` 显示该记录的改动只有新增块，以及该 worktree 里 `git status --porcelain goals/` 为空。
- [ ] **AC6（schema + shape）**：`node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ac1063-declaration-mirror-without-disposition.md` exit 0；`"$QUAY_CLI" task check gap-ac1063-declaration-mirror-without-disposition --json` 的 `missing` 为 `[]`。

## DoD

- **判据在 driver 实际评分的那棵树上为真，且是从已提交的 store 重新推出来的**：在**新检出**（或新 fan-in 后的 goal 树）上复跑一次 criterion，exit 0 且 stdout `oneWay:0`，并同时贴 `evaluationRoot` 与 `treeSha`（与写后树一致）。⛔ 只在做过写的那份工作树里绿不算。
- **绿不是自报**：同一份 `goals/` 副本删掉镜像块后仍 exit 1 且只点名该对；两态（补 ⇒ 0 / 撤 ⇒ 1）的读数与退出码一起在场。
- **镜像是 store 的写面写出来的**：有 store 自己的提交行（`goals: AC-1042 field:superseded-by by cli:…`），`git status --porcelain goals/` 为空；⛔ 不是手改 `goals/*.md`，`git show <commit>` 的 diff 里 `[+-]status:` 计数为 0。
- **没有替人做处置**：AC-1042 仍是 `status: achieved`，AC-1044 的 `supersedes: [AC-1042]` 原样；任务正文里写明「退役仍是人的动作」以及本任务为什么不需要那道裁定（一/三两条读数）。
- **所依赖的机制被测试钉住**：正 / 负 / 两态三臂在 `node --test` 下实跑通过并贴 `tests / pass / fail`（⛔ 不以「测试文件存在」或「夹具能产出」代替实跑与真实根读数，硬规则 4 推论三）。

## Touches

- tasks/gap-ac1063-declaration-mirror-without-disposition.md
- goals/AC-1042-an-active-goal-must-carry-at-least-one-enforceable-ac-every.md
- packages/quay/test/goal-supersede-declaration-vs-disposition.test.mjs
