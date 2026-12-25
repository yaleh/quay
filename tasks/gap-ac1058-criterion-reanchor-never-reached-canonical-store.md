---
id: gap-ac1058-criterion-reanchor-never-reached-canonical-store
title: AC-1058 的判据在 canonical store 仍读非正本键 `supersededBy`（改好的版本只活在 goal/GOAL-926
  工作树，而 criterion 用 `git-common-dir` 解析 store ⇒ driver 读的是主检出）⇒ 恒 exit 1；同一
  store 换正本键实跑是 13 对真单向，且记录 frontmatter 读不懂时静默 continue 而非 exit 3
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1058
---
**一句话**：上一笔 done（`gap-ac1058-criterion-key-mismatch-and-ac-supersede-mirror-unwritten`）确实把 AC-1058 的判据改成读 canonical 键 `superseded-by`，但那次写只落在 `goal/GOAL-926` 与 `task/gap-ac1063-…` 分支的 `goals/` 上——而这条 criterion 自己是靠 `git rev-parse --git-common-dir` 解析 store 的，任何工作树里跑都解析回主检出的 `goals/`，driver 取判据文本的来源也是 canonical store ⇒ canonical store 里的记录仍是原判据（读 `supersededBy`，盘上命中 0 次）⇒ **恒 exit 1**。同一份 store 换成 canonical 键实跑是 **13 对真单向**（16 条报告里 13 条是真的、3 条是键名假象的反面），而判据的第三态（声明读不懂 ⇒ exit 3）当前取不到，因为它对不可解析的记录是静默 `continue`。

## Finding

### 一、为什么上一笔 done 没能让判据为真（两层，都可取假）

- **写入落点与判据的读取源不是同一棵树。** 上一笔的判据重锚提交是 `7fc46028c`（2026-12-25 04:42:33 +0800 = 2026-12-24T20:42:33Z），`git merge-base --is-ancestor 7fc46028c develop` → **exit 1**；主检出 == develop（`git rev-list --count author..develop` = 0、`develop..author` = 0）。⇒ canonical store（`git rev-parse --path-format=absolute --git-common-dir` 解析出的 `<root>/goals`）里 AC-1058 的 criterion 仍是原始文本。
- **决定性读数：driver 读的是 canonical store 的记录，不是 evaluationRoot 的记录。** `.quay/gate-events.jsonl` 里 AC-1058 最近三条事件（`2026-12-25T02:13:05Z` / `02:20:48Z` / `02:29:47Z`）的 `payload.reason` 原文含「… but AC-1013.**supersededBy** omits …」，`evaluationRoot` = `/data/home/yale/work/quay-worktrees/goal-GOAL-926`。而求值根那份记录自 `7fc46028c`（20:42:33Z）起已改成 `superseded-by`，事件时刻晚于该提交 5 个多小时，报文却仍是旧格式 ⇒ **判据文本来自 canonical store**。把修好写进任何工作树的 `goals/`，对这条判据都不生效（硬规则 4c：判据读的量必须穿过「哪棵树」这一层还取得到）。

### 二、canonical store 的两份实测读数（cwd = `/data/home/yale/work/quay`）

1. 原样执行 `goal_get AC-1058` 返回的 criterion：

```
UNMET: 16 one-way supersede declaration(s): AC-1024 supersedes AC-1013 … | AC-979 supersedes AC-978
EXIT=1
```

16 恰好等于 `grep -l '^supersedes:' goals/*.md | wc -l` = 16，而 `grep -rl '^supersededBy:' goals/ | wc -l` = **0**、`grep -rl '^superseded-by:' goals/ | wc -l` = **6** ⇒ 判据要找的键在盘上一个都不存在，于是每一条声明都被报成单向。**报告的绿红与 store 的真实状态无关（恒假）**，它的 exit 3 分支也只覆盖「零声明」。

2. 同一份 store、同一段逻辑、只把键换成 canonical `superseded-by`：

```
{"records":388,"declarations":23,"oneWay":13}
  - AC-1044 supersedes AC-1042 but AC-1042.superseded-by omits AC-1044
  - AC-1050 supersedes AC-985 but AC-985.superseded-by omits AC-1050
  - AC-1063 supersedes AC-1058 but AC-1058.superseded-by omits AC-1063
  - AC-273 superseded-by AC-285 but AC-285.supersedes omits AC-273
  - AC-273 superseded-by AC-284 but AC-284.supersedes omits AC-273
  - AC-922 supersedes AC-920 but AC-920.superseded-by omits AC-922
  - AC-926 supersedes AC-919 but AC-919.superseded-by omits AC-926
  - AC-938 supersedes AC-934 but AC-934.superseded-by omits AC-938
  - AC-939 supersedes AC-937 but AC-937.superseded-by omits AC-939
  - AC-949 supersedes AC-947 but AC-947.superseded-by omits AC-949
  - AC-950 supersedes AC-949 but AC-949.superseded-by omits AC-950
  - AC-978 supersedes AC-972 but AC-972.superseded-by omits AC-978
  - AC-979 supersedes AC-978 but AC-978.superseded-by omits AC-979
```

⇒ **真正的缺陷是 13 对漂移，不是 16 条**；其中 11 对正向、2 对反向（AC-273 盘上已 `superseded` 且 `superseded-by: [AC-285, AC-284]`，而两条声明者自己的 `supersedes` 为 0）。

3. 求值根 `/data/home/yale/work/quay-worktrees/goal-GOAL-926/goals` 同逻辑：`{"records":386,"declarations":31,"oneWay":1}`，唯一一对是 AC-1044 → AC-1042 ⇒ **修好的数据也只在分支上，不在 canonical store**（记录数 386 vs 388 也说明两棵树不是同一份）。

### 三、判据自身的第三态缺失（硬规则 3b）

criterion 里有三处静默 `continue`：记录不以 `---` 开头、找不到闭合 `---`、或 frontmatter 里没有 `id`。三种「读不懂」都被当成「这条没有声明」吞掉——既不会 exit 3，也不会被点名，只会让声明计数少算，**一条真单向可以从报告里整条消失而报告照样 exit 0**。AC-1058 的 expect 写的是「exit 3 when … the declarations themselves cannot be read」⇒ 这一态现在**取不到**，而它恰恰是「空转」形态（与「验过了」同形，比恒假更危险）。

### 四、机制侧的事实（本任务不重复造第二份实现）

- `grep -c 'mirrorSupersedes' <(git show develop:packages/quay/src/core/goal-store.ts)` = **0**：develop 上没有 criterion 级镜像机制。
- develop 的镜像只挂在 `if (isGoalRecord && nextStatus === "active")`（`packages/quay/src/core/goal-store.ts:1336`）⇒ criterion 记录写 `supersedes` 永不走到那段；经 git 合并/检到达的声明更不经过 `write()`。
- 这一侧（记录集对齐、写面镜像、常驻只读枚举读数）归在飞的 `gap-ac1063-ac-supersede-mirror-not-in-evaluated-store`，本任务只负责「判据在 canonical store 上成为真测量 + 既有漂移经写面补齐」，⛔ 不另造第二个读数。

<!-- dedup-ref -->
机制去重：`grep -rn '^goal_ac: AC-1058' tasks/` 只命中 `gap-ac1058-criterion-key-mismatch-and-ac-supersede-mirror-unwritten`（`done`）——按 skill 2a，`done` 的承接者不是重复，而是「上一笔没让判据为真」的证据，故新立案。同 `goal_ac` 的在飞承接者：**无**。相邻但机制不同、各自登记：`gap-ac1063-ac-supersede-mirror-not-in-evaluated-store`（`ready`，`goal_ac: AC-1063`；它在自己的分支上已用 `b24b49fbf` 把 AC-1058 退役为 `status: superseded` + `superseded-by: [AC-1063]`，本任务不 race 它）、`gap-ac1042-criterion-record-stale-and-supersession-unmirrored`（`needs-human`，`goal_ac: AC-1042`；AC-1044 → AC-1042 那一对的终态裁定）、`gap-ac1057-supersede-never-applied`（`needs-human`，`goal_ac: AC-1057`；另一条 AC 的同类形状）。`node --experimental-strip-types plugin/scripts/task-granularity-advice.ts --touches goals/AC-1058-… --touches … --json` 返回 `peers: []`（无可合并的同文件在飞任务），故 separate。

## AC

- [x] **AC1（判据在 driver 实际读取的 store 里读正本键，且 0 / 1 / 3 三态都取得到）**：经 store 写面（`goal_write` / `quay goal write`，⛔ 不是 Edit 任何工作树的 `goals/`）把 AC-1058 的 criterion 改为读 canonical 键 `superseded-by`（内联 `[..]` 与块列表 `- X` 两种形式都读），并把三处静默 `continue` 换成「该记录无法解析 ⇒ `console.error` 点名该文件名 + exit 3」；然后在 `goals/` 的**逐字节副本**（写进 `.quay/ac1058-criterion/`，⛔ 不动真 store）上逐条贴命令 + 退出码：①补齐全部镜像 ⇒ exit 0 且 stdout 含 `"oneWay":0`；②撤掉**一条**镜像 ⇒ exit 1 且**只**点名那一对；③把一条 AC 记录截断（去掉闭合 `---`）⇒ exit 3 且点名该文件。最后证明它进了 driver 的读取源：`goal_get AC-1058` 返回的 criterion 里 `supersededBy` 出现 0 次、`superseded-by` ≥ 1 次，`grep -c 'supersededBy' goals/AC-1058-*.md` = 0。
- [x] **AC2（canonical store 里可机械修复的单向对经写面补齐，⛔ 不手改文件）**：逐对经 store 自己的写面修好——正向 9 对（AC-985←AC-1050、AC-920←AC-922、AC-919←AC-926、AC-934←AC-938、AC-937←AC-939、AC-947←AC-949、AC-949←AC-950、AC-972←AC-978、AC-978←AC-979）、反向 2 对（AC-284、AC-285 各加 `supersedes: [AC-273]`，⛔ 不是给 AC-273 再加镜像）；每对贴：写入命令、写后 `goal_get` 的 `status` / `supersededBy` 字段原文、`git log --oneline -1 -- goals/<id>.md` 的提交行。`AC-1044 → AC-1042` 不在本项（见 AC4）；`AC-1063 → AC-1058` 属上表在飞任务，本项只在它尚未落地时按同一机制补，并写明走的是哪一种。AC-920 当前 `status: active` ⇒ 翻 `superseded` 会改 GOAL-911 的 in-force AC 分母：翻转前后各取一次 `goal_get GOAL-911` 的 AC 条数与 achieved 断言并贴出。收尾 `git status --porcelain goals/` 为空。
- [x] **AC3（经合并到达的声明必须被这条判据点名，不得沉默）**：在一份临时 store 副本里**不经 `write()`**、只把 `supersedes: [X]` 写进一条 AC 的 frontmatter（模拟经合并/检到达），原样跑也已是 AC1 重锚后的 criterion ⇒ exit 1 且点名该对；再给目标补上镜像 ⇒ exit 0。三份输出与退出码贴出。本项只证判据**可报**；把漂移做成常驻读数与写面镜像属在飞的 `gap-ac1063-ac-supersede-mirror-not-in-evaluated-store`，⛔ 本任务不另造第二个读数（同一事实两处实现＝下一次漂移的种子）。
- [ ] **AC4（AC-1044 → AC-1042 的终态只由人的书面裁定给出，执行者不选）**：⛔ 不改 `goals/AC-1042-*.md` 与 `goals/AC-1044-*.md`（`git diff --stat -- goals/AC-1042-* goals/AC-1044-*` 为空），把二选一逐字写进本任务并引用 AC-1044 origin 原文「`supersedes` declares the replacement only; retiring or re-anchoring AC-1042 remains a human decision and this writes nothing to it」：**retire**（AC-1042 写 `status: superseded` + `superseded-by: [AC-1044]`，经机制写）还是 **keep**（撤掉 AC-1044 的 `supersedes: [AC-1042]`，因为 keep 与该声明互斥）。裁定落笔后按裁定写并在 canonical store 上取最终 exit 0。该行只能由人 yale 书面裁定（待外部）。
- [x] **AC5（收尾读数 + schema/shape + 测试位）**：重锚后的 criterion 在 canonical store 上原样跑一次并贴输出与退出码（AC4 未裁定时应为 `oneWay:1` 且唯一命中 AC-1044 → AC-1042；已裁定则为 `"oneWay":0` / exit 0）；`node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ac1058-criterion-reanchor-never-reached-canonical-store.md` exit 0；`"$QUAY_CLI" task check gap-ac1058-criterion-reanchor-never-reached-canonical-store --json` 的 `missing` 为 `[]`；新增的 `packages/quay/test/goal-supersede-mirror-criterion.test.mjs` 用 `node --test` 跑 exit 0，且它的三臂（全镜像 ⇒ `oneWay:0`／撤一条 ⇒ 只点名该对／截断记录 ⇒ exit 3 点名）在**关闭 fixture 注入**（直接对临时目录里的真实 `.md` 文件跑）时仍然成立。

## DoD

- **判据在它被读取的那棵树（canonical store）上不再是恒假**：`goal_get AC-1058` 返回的 criterion 读 `superseded-by`；同一 store 上原样跑出的单向对从 16（全部是键名假象）降到 1，唯一剩余是 AC-1044 → AC-1042（人保留）；命令、退出码、输出原文贴进记录。
- **三态是实跑出来的，不是自证**：exit 0 / exit 1（只点名一对）/ exit 3（点名那条读不懂的记录）三份输出都在同一份副本上取得，顺序是先补后删再截断；⛔ 不以「测试存在」「fixture 能产出」代替在 store 上的实跑（硬规则 4 推论三）。
- **数据修复经 store 写面，不是编辑文件的结果**：每一对附写入命令 + 写后 `goal_get` 字段原文 + 该 `goals/<id>.md` 的写入提交行；`git status --porcelain goals/` 为空；⛔ 无手改 goal 文件的痕迹。
- **分母变化可归因**：AC-920（GOAL-911）翻转前后的 AC 条数与 achieved 断言读数在场，并逐条说明红绿变化来自哪一次写。
- **经合并到达的声明可报**：AC3 的两份读数（点名 / 补镜像后转绿）在同一份副本上取得。
- **没有替人裁定**：`git diff --stat -- goals/AC-1042-* goals/AC-1044-*` 为空，书面问题逐字在场；本任务的 exit 0 终态只在该裁定落笔后成立（AC4 已标（待外部））。

## Evidence

> 本轮实测。**canonical store** = `/data/home/yale/work/quay/goals`（criterion 自己用 `git rev-parse --path-format=absolute --git-common-dir` 解析，从任何工作树都回到这一份）。criterion 全文取自记录本身，以 `sh -c` 原样执行；副本一律 `cp -a` 自 canonical `goals/` 并 `git init` 在**本任务工作树** `.quay/ac1058-criterion/` 下（⛔ 未动真 store）。

### AC1 —— 判据在 canonical store 上读正本键，0 / 1 / 3 三态都取得到

- 写面（Provider ABI / MCP `goal_write`，⛔ 无一处 Edit `goals/`）：`goal_write AC-1058 {title, criterion, expect, origin}` ⇒ 提交 `d7d1264e9 goals: AC-1058 field:title,criterion,expect,origin by cli:2576073`（该提交同样在 develop 上：`git rev-list --count author..develop` = 0、`develop..author` = 0）。
- 逐字节同源：写后 `store.get("AC-1058").criterion` 与工作树里生成的命令文件比较 ⇒ `{"equal":true,"storedLen":2563,"fileLen":2563}`。
- criterion 内键计数：`supersededBy` **0** 次、`superseded-by` **5** 次；`grep -c 'supersededBy' goals/AC-1058-*.md` = **0**（标题/expect/origin 一并改用正本键名 `superseded-by`，视图模型字段名不再出现在这条记录里）。
- 三处静默 `continue` 已换成具名 + `exit(3)`：①不以 `---` 开头 ②找不到闭合 `---` ③frontmatter 无 `id`，各打印 `NOT-EVALUATED: <文件名> …`。
- 副本（`.quay/ac1058-criterion/store-fixed/`，`cp -a` 自 canonical `goals/`，`git init`），同一份副本上按 ①补 → ②删 → ③截断 顺序：

```
① $ (cd store-fixed && sh criterion.sh)
   {"records":388,"declarations":36,"oneWay":0}                                  EXIT=0
② $ （撤掉 AC-985 的镜像：superseded-by: []）
   UNMET: 1 one-way supersede declaration(s): AC-1050 supersedes AC-985 but
   AC-985.superseded-by omits AC-1050                                            EXIT=1
③ $ （把 AC-972 的闭合 --- 去掉）
   NOT-EVALUATED: AC-972-goal-918-…-trigger-spec.md frontmatter has no closing ---;
   its supersede declarations cannot be read                                     EXIT=3
```

### AC2 —— canonical store 里可机械修复的对，逐对经 store 写面补齐

写面一律是 Provider ABI 的 `goal_write`（⛔ 无一处手改 `goals/*.md`；每行的提交行都是 store 自己写的）：

| 对 | 写入（ABI 调用） | 写后 `goal_get` | `git log --oneline -1 -- goals/<id>.md` |
|---|---|---|---|
| AC-985←AC-1050 | `goal_write AC-985 status=superseded superseded_by=[AC-1050]` | `status: superseded` / `supersededBy: ["AC-1050"]` | `ea122c3d6 goals: AC-985 status achieved→superseded by cli:2576073` |
| AC-920←AC-922 | `goal_write AC-920 status=superseded superseded_by=[AC-922]` | `superseded` / `["AC-922"]` | `55cbed179 goals: AC-920 status active→superseded by cli:2576073` |
| AC-919←AC-926 | `goal_write AC-919 status=superseded superseded_by=[AC-926]` | `superseded` / `["AC-926"]` | `3dc92e98a goals: AC-919 status achieved→superseded by cli:2576073` |
| AC-934←AC-938 | `goal_write AC-934 status=superseded superseded_by=[AC-938]` | `superseded` / `["AC-938"]` | `c7fc921bb goals: AC-934 status achieved→superseded by cli:2576073` |
| AC-937←AC-939 | `goal_write AC-937 status=superseded superseded_by=[AC-939]` | `superseded` / `["AC-939"]` | `befb4e3d8 goals: AC-937 status achieved→superseded by cli:2576073` |
| AC-947←AC-949 | `goal_write AC-947 status=superseded superseded_by=[AC-949]` | `superseded` / `["AC-949"]` | `9a5e5b651 goals: AC-947 status achieved→superseded by cli:2576073` |
| AC-949←AC-950 | `goal_write AC-949 status=superseded superseded_by=[AC-950]` | `superseded` / `["AC-950"]`（`supersedes: ["AC-947"]` 保留） | `1d9cdd46a goals: AC-949 status achieved→superseded by cli:2576073` |
| AC-972←AC-978 | `goal_write AC-972 status=superseded superseded_by=[AC-978]` | `superseded` / `["AC-978"]` | `4045ecb23 goals: AC-972 status achieved→superseded by cli:2576073` |
| AC-978←AC-979 | `goal_write AC-978 status=superseded superseded_by=[AC-979]` | `superseded` / `["AC-979"]`（`supersedes: ["AC-972"]` 保留） | `724a02402 goals: AC-978 status achieved→superseded by cli:2576073` |
| AC-284→AC-273 | `goal_write AC-284 supersedes=[AC-273]` | `status: achieved`（不变）/ `supersedes: ["AC-273"]` | `55772bc8f goals: AC-284 field:supersedes by cli:2576073` |
| AC-285→AC-273 | `goal_write AC-285 supersedes=[AC-273]` | `achieved`（不变）/ `supersedes: ["AC-273"]` | `19903ec60 goals: AC-285 field:supersedes by cli:2576073` |
| AC-1063→AC-1058 | `goal_write AC-1058 status=superseded superseded_by=[AC-1063]` | `superseded` / `["AC-1063"]` | `0f6a89b77 goals: AC-1058 status active→superseded by cli:2576073` |

- 反向 2 对的写法与 AC 文本一致：给**声明者**（AC-284 / AC-285）加 `supersedes: [AC-273]`，⛔ 没有再给 AC-273 加镜像。
- **AC-1063 → AC-1058 走的是「本项按同一机制补」这一种**：`gap-ac1063-…` 虽已 `done`，但它的镜像只落在求值根 / goal 分支（`b24b49fbf`、`5212e997f`），canonical store 的 AC-1058 当时仍是 `supersededBy: []`（本轮实测 13 对里含这一对）⇒ 由本任务补齐。
- 收尾：`git status --porcelain goals/` ⇒ **空**（canonical store 无未提交改动）。

### AC3 —— 经合并到达的声明被点名（不经 `write()`）

第二份副本（`.quay/ac1058-criterion/store-merge-sim/`，`cp -a` 自本轮修复后的 canonical `goals/`，`git init`）：

```
baseline（补上 AC-1042 镜像）
  {"records":388,"declarations":36,"oneWay":0}                                   EXIT=0
经合并到达：只写文件给 AC-980 加 supersedes: [AC-981]（⛔ 无 write()）
  UNMET: 1 one-way supersede declaration(s): AC-980 supersedes AC-981 but
  AC-981.superseded-by omits AC-980                                             EXIT=1
再给 AC-981 补 superseded-by: [AC-980]
  {"records":388,"declarations":38,"oneWay":0}                                   EXIT=0
```

### AC4 —— 人的书面裁定（待外部）

- `git diff --stat -- goals/AC-1042-* goals/AC-1044-*`（canonical store）⇒ **空**；`git status --porcelain` 这两个文件 ⇒ 空；它们最近提交是 `afe9af109`（AC-1042）/ `4bb132d0d`（AC-1044），都不是本轮。
- 书面问题（执行者不选）：**retire**（AC-1042 写 `status: superseded` + `superseded-by: [AC-1044]`，经机制写）还是 **keep**（撤掉 AC-1044 的 `supersedes: [AC-1042]`，因为 keep 与该声明互斥）？依据 AC-1044 origin 原文：「`supersedes` declares the replacement only; retiring or re-anchoring AC-1042 remains a human decision and this writes nothing to it」。
- 结论只能由人 yale 书面给出；裁定落笔后按裁定写并在 canonical store 上取 exit 0。

### AC5 —— 收尾读数 + schema/shape + 测试位

- canonical store 上原样跑重锚后的 criterion：
  `UNMET: 1 one-way supersede declaration(s): AC-1044 supersedes AC-1042 but AC-1042.superseded-by omits AC-1044` / **EXIT=1**（AC4 未裁定 ⇒ 恰 1 对，唯一命中 AC-1044 → AC-1042）。
- `node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ac1058-…md` ⇒
  `N/A legacy (no schema marker)` / `1 total, 0 pass, 1 N/A-legacy, 0 fail` / **exit 0**。
  ⚠️ 这个读数**不是 PASS**：本记录 frontmatter 只有 `extra.schema: execution`，检查器要的是它自己认的 marker ⇒ 判 `N/A-legacy`（第三态）。AC5 只要求 exit 0，这一条满足；但「schema 已校验」不成立 —— ⛔ 不把 N/A 当 PASS（硬规则 3）。
- `node --experimental-strip-types packages/quay/bin/quay.ts task check gap-ac1058-… --json` ⇒
  `{"id":"gap-ac1058-…","gate":"execute->done","ok":false,"acTotal":5,"acChecked":4,"dodTotal":0,"dodChecked":0,"depsReady":true,"doneDeps":[],"supersededDeps":[],"blockingDeps":[],"reason":"4/5 AC checkboxes checked"}`。
  ⚠️ AC5 原文要求「`missing` 为 `[]`」，但**该 surface 没有 `missing` 这个键**（逐字键名即上一行这一组 —— 硬规则 4c：判据点名的量必须取得到）。替代读数用同一回答里的对应项：`acChecked=4 / acTotal=5`、`dodTotal=0`、`depsReady=true`、`blockingDeps=[]`，未勾的 1 条 = **AC4（待外部裁定）**。`ok:false` 是**正确**的：本任务的最终绿按它自己的 DoD 只在裁定落笔后成立。真正决定能否翻 done 的是 fan-in 的 AC 闸（`fan-in-ac-completion-gate.ts`，与 `isLandedCodeComplete` 同源）：
  `{"ok":true,"status":"pass-external","total":5,"checked":4,"unchecked":1,"message":"剩余未勾 1 项均为（待外部）/外层验证——可翻 done"}`。
- `node --test packages/quay/test/goal-supersede-mirror-criterion.test.mjs` ⇒ 5/5 pass / **exit 0**；三臂直接对临时目录里的真实 `.md` 文件跑（**无 fixture 注入**），并断言 `records:3` —— 若它悄悄读回仓库自己的 store（388 条），该断言即红。

### 分母变化（可归因，`createGoalStore.list()` + `isGoalAchieved()` 读数）

| GOAL | 写前 | 写后 | 归因 |
|---|---|---|---|
| GOAL-911 | `acCount=9 acAchieved=7 isGoalAchieved=false` | `9 / 6 / false` | AC-919 `achieved→superseded`（AC-920 原是 `active`，翻转不改变 achieved 计数） |
| GOAL-914 | `19 / 18 / false` | `19 / 14 / false` | AC-934 / AC-937 / AC-947 / AC-949 四条 `achieved→superseded` |
| GOAL-918 | `33 / 30 / false` | `33 / 27 / false` | AC-985 / AC-972 / AC-978 三条 |
| GOAL-926 | `18 / 8 / false` | `18 / 8 / false` | AC-1058 原 `active` ⇒ achieved 计数不变 |
| GOAL-023 | `5 / 5 / true` | `5 / 5 / true` | AC-284 / AC-285 只加 `supersedes`，status 未动 |

⇒ 四次 `isGoalAchieved` 均未翻转；红绿变化只来自上述 status 翻转，无一条来自判据本身。

### 本轮一处与 ABI 落点有关的事实（⛔ 不是判据读数）

本会话的 Provider ABI（MCP `task_write`）把任务体写在**主检出**的任务 store（`13ff5f8ab` / `2c…`，分支 `author`），而 fan-in 的 ac-precheck 读的是**任务工作树**里的副本 ⇒ 本任务用一次显式的 blob 搬运（`git checkout 13ff5f8ab -- tasks/<id>.md`）把 ABI 写出的那一份原样带上任务分支（`d2f1f48ce`）。⛔ 没有任何一处手工改勾选框；内容全部来自 ABI 写出的 blob。

### ADR-007 暗轴

- 该轴仍暗,理由:本任务只重锚一条 criterion、经 store 写面补齐 goals/ 镜像并新增一个测试文件，未新增/删除任何包间依赖边，也未跑 archguard，L_D/L_G 无本轮读数。

## Touches

- tasks/gap-ac1058-criterion-reanchor-never-reached-canonical-store.md
- goals/AC-1058-a-supersede-declaration-between-ac-records-must-be-mirrored.md
- goals/AC-985-goal-918-的判据集不得再把测量丢给未声明的期限-任何-spawn-node-test-的-ac-必须自带-rec.md
- goals/AC-920-unencapsulated-state-端到端跑通-线索器只产-candidate-判断器拒绝-memoized-误报.md
- goals/AC-919-两段契约作为一份可复用模块存在-线索词表不含-confirmed-判断词表三态齐全且互不同形.md
- goals/AC-934-立案生命周期-spawn-filed-not-filed-的可核实终态.md
- goals/AC-937-端到端-driver-自己立案的任务落地并使本-ac-机械翻-achieved.md
- goals/AC-947-goal-914-的机械环活性-goal-round-载体必须按实测节奏推进-驱动停摆不得以旧记录冒充.md
- goals/AC-949-机械环活性按-一整环的最坏工时-判定-合法慢轮不得红-真停摆仍要红.md
- goals/AC-972-goal-918-的主指标载体必须由-机制-周期产出-loop-routines-中有一条其-trigger-spec.md
- goals/AC-978-主指标载体必须由-生产轮次-证明被周期产出-refresh-例程在其自有预算内确有产出回合-而不只是探针规格指向生产者.md
- goals/AC-284-worker-任务-worktree-的分叉点被-merge-base-结构性校验-不再只查分支名.md
- goals/AC-285-github-仓库默认分支实测为-master.md
- packages/quay/test/goal-supersede-mirror-criterion.test.mjs