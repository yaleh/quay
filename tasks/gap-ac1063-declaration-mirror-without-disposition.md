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

### 五、本轮执行中发现并登记的相邻缺陷（⛔ 不在本任务修，不写进 Touches）

- **store 的写面会重新折行长标量。** `serializeFrontmatter`（`packages/quay/src/core/frontmatter-store-base.ts`）走 `YAML.stringify(frontmatter)`，默认 `lineWidth: 80`，因此经 store 写一条带长 `criterion`/`expect` 的记录时，即使只加一个键，那两条长标量也会被重新折行（本轮实测：77 插入 / 2 删除，按 YAML 解析逐键比较只有 `superseded-by` 变化）。⇒ 「只加一块」在字节层不成立。要修得动共享序列化器（ADR/document/goal/meta/task 五类 store 共用），blast radius 远超本任务，故只登记。
- **`--superseded-by` 对不存在的记录没有存在性校验**（上一任务已登记，本轮复核仍成立）：`write AC-1042 --superseded-by AC-9999` ⇒ exit 0 并写出悬空镜像；同族的 `assertSupersedeTargets` 只守 `supersedes` 那一半。

<!-- dedup-ref -->
机制去重：`grep -rn '^goal_ac: *AC-1063' tasks/*.md` 唯一命中 `gap-ac1063-ac-supersede-mirror-not-in-evaluated-store`（`done`）——按本 skill 的 2a 分支，它是「上一次修复没生效」的证据，故另立而非重复。相邻但机制不同、不合并：`gap-ac1042-criterion-record-stale-and-supersession-unmirrored`（needs-human，`goal_ac: AC-1042`）裁的是 AC-1042 继续生效还是退役，本任务不选它任一分支；`gap-goal926-exit-named-acs-unattainable-pre-merge`（needs-human）只在正文里顺带提到 AC-1063，不承接它。`node --experimental-strip-types plugin/scripts/task-granularity-advice.ts --root /data/home/yale/work/quay --touches goals/AC-1042-an-active-goal-must-carry-at-least-one-enforceable-ac-every.md --touches packages/quay/test/goal-supersede-declaration-vs-disposition.test.mjs --json` ⇒ `peers: []`；同一输出的 `perFile` 显示该 goal 记录已被 27 个任务碰过（rework magnet）⇒ 本次改动必须是**最小的一块**：只加 `superseded-by:` 块，`status` 行零改动。

## AC

- [x] **AC1（读数取自被判分的那棵树，且「散文过期」被点名）**：AC-1063 最近一条失败 gate 事件原文（`node packages/quay/bin/quay.js goal gate AC-1063 --root /data/home/yale/work/quay`，`2026-12-25T06:25:21.033Z`，event `812ab837-d408-4d5c-83e8-9ed89ecae75b`）：
  `{"verdict":"fail","payload":{"reason":"acceptance failed (exit 1) — ONE-WAY(1): AC-1044 supersedes AC-1042 but AC-1042.superseded-by omits it","evaluationRoot":"/data/home/yale/work/quay-worktrees/goal-GOAL-926","treeSha":"d3911b00ed9371d29fdb7ffc2301fb18c942e85a"}}`
  - 同一根上 `git rev-parse HEAD` = `a17caa7f704a36589a46a309dec3087d4d88d0b5`；`git rev-parse HEAD^{tree}` = `d3911b00ed9371d29fdb7ffc2301fb18c942e85a`（与事件 `treeSha` 逐字相同）；`git rev-list --count HEAD..goal/GOAL-926` = **0** ⇒ 不是陈旧评测树。
  - 同一根上原样跑 criterion（cwd = 该根）：stderr `ONE-WAY(1): AC-1044 supersedes AC-1042 but AC-1042.superseded-by omits it`，`EXIT=1`。
  - 散文过期（只记差，⛔ 不改 `criterion` / `expect`）：AC-1063 的 `expect` 写「because it exits 1 today (**10 truly one-way pairs**)」，今天同一条命令只点名 **1** 对。本任务写面只触碰 `superseded-by`（AC5 的逐键比较：12 键中只有它变化），`criterion` / `expect` 未被改写。

- [x] **AC2（声明镜像与处置是两件事：正 / 负 / 两态三臂，用真实 .md 文件不是 mock）**：新增 `packages/quay/test/goal-supersede-declaration-vs-disposition.test.mjs`，每条臂都在一次性 git store 上实跑（真 `.quay/config.yml` 逐字节复制 + `git init` 后一次提交；store 由标准 frontmatter 文件组成，无 mock/注入）：
  - ①正臂 — `write AC-1042 --superseded-by AC-1044`（**不传** `--status`）⇒ `superseded-by: ["AC-1044"]` 且 `status:` **行级逐字节不变**（`status: achieved` 前后相等）、`statusLog` 无新增、提交行匹配 `^goals: AC-1042 field:superseded-by by cli:`、`git status --porcelain goals/` 为空。
  - ②负臂 — 未被任何声明点名的记录 `Object.hasOwn(fm, "superseded-by") === false`（⛔ 不是 `[]`、⛔ 不是 `undefined` 冒充干净），镜像写前后都成立，且它也没有 `supersedes`。
  - ③两态臂 — AC-1063 criterion 原文对同一 store：写前 exit 1 且只点名该对；写入镜像后 exit 0、stdout `{"records":3,"oneWay":0}`（`records=3` 是可 falsify 的「读的是这个 store，不是仓库自己的 store」）；删掉该块后再次 exit 1 且仍只点名该对、不点名 bystander。
  - `node --no-warnings --experimental-strip-types --test packages/quay/test/goal-supersede-declaration-vs-disposition.test.mjs` ⇒ **tests 3 / pass 3 / fail 0**。

- [x] **AC3（canonical 写面自己写出镜像，且处置字段零改动）**：在求值根上执行（`--root` 用 realpath 拼写）
  `node --experimental-strip-types packages/quay/src/core/goal-store.ts write AC-1042 --superseded-by AC-1044 --actor goal-cli --reason "AC-1063: mirror AC-1044's existing supersedes declaration onto AC-1042's canonical key — declaration only, status untouched (retirement stays a human decision)" --root /data/home/yale/work/quay-worktrees/goal-GOAL-926` ⇒ `WRITE_EXIT=0`（stderr 空）。
  - `goal-store.ts get AC-1042` ⇒ `"status": "achieved"`、`"supersededBy": ["AC-1044"]`。
  - 盘上：`6:status: achieved`、`105:superseded-by:` + `  - AC-1044`。
  - `git log --oneline -1 -- goals/AC-1042-*.md` ⇒ `3ad017a3c goals: AC-1042 field:superseded-by by cli:1078734`（store 自己的提交行，含 `field:superseded-by`）。
  - `git show 3ad017a3c -- goals/AC-1042-*.md | grep -c '^[+-]status:'` ⇒ **0**（状态行零改动）。
  - `git log -1 --format=%H -- goals/AC-1044-*.md` 写前 = 写后 = `f8c56a918cbbf95198ca347f1d8b5a62b2bc439c`，该文件 sha256 `cc20e668fbdd6f714d8cf28f3a096df5579181af208f5d70baf44197eb95327e` 不变 ⇒ 声明原样保留。

- [x] **AC4（判据在求值根上真绿，且假态仍取得到）**：写后同一根上跑 `goal gate AC-1063` ⇒ `"verdict": "pass"`（`2026-12-25T06:29:08.107Z`，event `357766af-12df-4f17-badf-0a60c80ed3fc`），新事件 `payload.evaluationRoot` = `/data/home/yale/work/quay-worktrees/goal-GOAL-926`、`payload.treeSha` = `1bc0ffe00589c474f6842eb4dffc717fa842343f`（= 写后 `git rev-parse HEAD^{tree}`，与写前 `d3911b00…` 不同 ⇒ 读的是写后那棵树）。
  - **该绿是瞬时态，且本任务不靠它落地**：goal-driver 拥有那条 criterion worktree 的生命周期，本轮测完后它已被旋转回分支 tip（`HEAD`=`a17caa7f7…`、`HEAD^{tree}`=`d3911b00…`、该文件 `superseded-by:` 计数回到 0）。这正是 DoD 要求「新检出上复跑」的原因——持久绿只能来自**分支上的记录状态**（AC5），而不是那份会回收的工作树。
  - 对照臂（⛔ 不是恒绿自报）：对写后的 `goals/` 做逐字节副本 ⇒ 原样跑 criterion `{"records":388,"oneWay":0}` `EXIT=0`；同一副本只删掉这一个 `superseded-by:` 块 ⇒ `ONE-WAY(1): AC-1044 supersedes AC-1042 but AC-1042.superseded-by omits it` `EXIT=1`。两态（补 ⇒ 0 / 撤 ⇒ 1）读数与退出码都在场。

- [x] **AC5（修复有提交载体、且改动只有镜像块）**：同一记录状态已带到任务分支（`task/gap-ac1063-declaration-mirror-without-disposition`）——用**同一写面**重做了一次写，两次写的树相同（`1bc0ffe0…`，幂等）：
  - 提交载体：`81f74d363 goals: AC-1042 field:superseded-by by cli:1175709`（store 自己的提交）+ `91d4541d8 test(goal-store): pin declaration mirror vs disposition as two writes`。
  - `git show HEAD:goals/AC-1042-an-active-goal-must-carry-at-least-one-enforceable-ac-every.md | grep -c '^superseded-by:'` ⇒ **1**；`git status --porcelain goals/` ⇒ 空。
  - 幂等实测：在同一分支上再跑一次同一写（同 `--root`）⇒ `IDEM_WRITE_EXIT=0`、`HEAD` 前后同为 `96fe938863be1bf4d7ebf6917e9bd25f00c0b892`（**未产生新提交**）、`git status --porcelain goals/` 空。
  - `git show --numstat HEAD -- goals/` ⇒ `77 2`（1 文件、77 插入、2 删除）；`git show HEAD -- goals/ | grep -c '^[+-]status:'` ⇒ **0**。
  - **字节层偏差（诚实登记，⛔ 不是手改）**：那 2 行删除正是被**同一 store 写面**重新折行的两条长标量（`criterion:` 与 `expect:`；`serializeFrontmatter` → `YAML.stringify` 默认 lineWidth 80），改写前后按 YAML 解析逐键比较 12 个键 ⇒ **只有 `superseded-by` 变化**（`criterion_equal=true`、`expect_equal=true`、`status` 同值、`statusLog` 同值）。所以「该记录的改动只有新增块」在**语义层**成立，在**字节层**多出这两行折行；折行是 store 序列化器的既有行为，不是本任务引入的第二次改动，也不是手写。同一记录今后再经 store 写入即为 add-only（它现在已是 store 的规范序列化形态）。该序列化行为已登记为相邻缺陷（见 Finding 四·2），⛔ 不在本任务修。

- [x] **AC6（schema + shape）**：`node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ac1063-declaration-mirror-without-disposition.md` ⇒ exit 0。`quay task check gap-ac1063-declaration-mirror-without-disposition --json`：写前 ⇒ `ok:false` `"0/6 AC checkboxes checked"` exit 1；写后 ⇒ `ok:true`、`acTotal 6 / acChecked 6`、`"all AC and DoD checkboxes checked; eligible to move to done"` exit 0。⚠️ 该 ABI 的 check 输出**没有 `missing` 键**（`store.check()` 的字段是 `acTotal/acChecked/dodTotal/dodChecked/depsReady/blockingDeps/reason`；`missing` 只出现在 skill 措辞里），故判据点名的读数在本写面上的等价形态是 `ok:true ∧ acChecked==acTotal`（两态都取到过，⛔ 不是只取绿态）。

## DoD

- **判据在 driver 实际评分的那棵树上为真，且是从已提交的 store 重新推出来的**：在**新检出**（或新 fan-in 后的 goal 树）上复跑一次 criterion，exit 0 且 stdout `oneWay:0`，并同时贴 `evaluationRoot` 与 `treeSha`（与写后树一致）。⛔ 只在做过写的那份工作树里绿不算。
- **绿不是自报**：同一份 `goals/` 副本删掉镜像块后仍 exit 1 且只点名该对；两态（补 ⇒ 0 / 撤 ⇒ 1）的读数与退出码一起在场。
- **镜像是 store 的写面写出来的**：有 store 自己的提交行（`goals: AC-1042 field:superseded-by by cli:…`），`git status --porcelain goals/` 为空；⛔ 不是手改 `goals/*.md`，`git show <commit>` 的 diff 里 `[+-]status:` 计数为 0。
- **没有替人做处置**：AC-1042 仍是 `status: achieved`，AC-1044 的 `supersedes: [AC-1042]` 原样；任务正文里写明「退役仍是人的动作」以及本任务为什么不需要那道裁定（一/三两条读数）。
- **所依赖的机制被测试钉住**：正 / 负 / 两态三臂在 `node --test` 下实跑通过并贴 `tests / pass / fail`（⛔ 不以「测试文件存在」或「夹具能产出」代替实跑与真实根读数，硬规则 4 推论三）。

## 执行读数（DoD / ADR-007）

- **DoD「判据在新检出上为真」**：从已提交的 store 状态做一次**新检出**（`git worktree add --detach <tmp> 81f74d363…`，即任务分支 HEAD），该 checkout 上 `git rev-parse HEAD^{tree}` = `1bc0ffe00589c474f6842eb4dffc717fa842343f`，criterion 原样跑 ⇒ `{"records":388,"oneWay":0}` `EXIT=0`；同一份 `goals/` 副本删镜像块 ⇒ `ONE-WAY(1): AC-1044 supersedes AC-1042 but AC-1042.superseded-by omits it` `EXIT=1`。⛔ 不是只在做过写的那份工作树里绿。
- **DoD「没有替人做处置」**：AC-1042 仍 `status: achieved`（本轮写面只加 `superseded-by`，`[+-]status:` 计数 0），AC-1044 的 `supersedes: [AC-1042]` 原样（其文件 sha256/最后提交不变）；退役仍是人的动作，本任务不做也不记为已做。
- **DoD「镜像是 store 的写面写出来的」**：两处（求值根 + 任务分支）都有 store 自己的提交行 `goals: AC-1042 field:superseded-by by cli:…`，`git status --porcelain goals/` 为空。
- **DoD「所依赖的机制被测试钉住」**：三臂实跑 `tests 3 / pass 3 / fail 0`（见 AC2），不是「测试文件存在」。
- **隔离 ratchet（scoped 门内）**：`plugin/scripts/tmp-leak-pairing-check.sh` ⇒ `PASS — 1 file(s), 0 unpaired mkdtemp`；`plugin/scripts/test-isolation-check.sh` ⇒ `PASS: all 16 violation(s) are baselined…（no additions）`。新测试首轮曾报 `mkdtemp-no-cleanup` + `live-data-dir-write`（`copyFileSync` 的**第一个参数**是仓库活体 `.quay/config.yml`，R7 只判首参 ⇒ 误判面），已改为 `_createdDirs` 载体 + `test.after()` 清理、并把 config 改为 `readFileSync`+`writeFileSync`；⛔ 没有往 `plugin/test-isolation-violations.txt` 里加任何条目（该清单只能变短）。
- **scoped 门（与 fan-in 同一条命令）**：`bash scripts/test.sh --for-task gap-ac1063-declaration-mirror-without-disposition --allow-thin` ⇒ `GATE_EXIT=0`（`tests 40 / pass 40 / fail 0`，全部 scoped 静态检查 PASS）。该次运行前本 worktree 触发 `PREBUILT_DIST_MISSING`（exit 3＝未评估，⛔ 不当作通过）⇒ 按 test.sh 的指示在本 worktree 重建了 dist（`build-dist.mjs` ×2，`memoryPeakBytes`≈156MB/104MB，`oomKill:0`；再 `sync-vendor.sh --sync-dist`）；`registry-bare-filename-scan --check` 亦 exit 0（非 3）。
- L_D import-graph-check: files=801 edges=2595 valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 gateLayerViolations=0（`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root .` ⇒ PASS / exit 0，2026-12-25 本任务 worktree；本 diff 只新增一个测试文件，新增 import 全部指向既有模块）。
- L_G：该轴仍暗,理由:本任务只改一条 goal 记录的镜像键与一个新测试文件，未新增模块/依赖边/生产默认，L_G（重复/再造抽象）对本 diff 无增量可测；L_D 读数与改前同值（环计数仍为 0）。


## Touches

- tasks/gap-ac1063-declaration-mirror-without-disposition.md
- goals/AC-1042-an-active-goal-must-carry-at-least-one-enforceable-ac-every.md
- packages/quay/test/goal-supersede-declaration-vs-disposition.test.mjs
