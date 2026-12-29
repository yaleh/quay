---
id: gap-ac1110-achieved-ac-gitignored-carrier-undecidable-at-judging-root
title: AC-1110 判据在评据根 exit 1（3/3）：achieved AC 绑定的 gitignored `.quay/`
  载体只活在主检出，AC-1059 的退休声明停在 develop 未到 goal 线
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1110
---
**type:** plan

## Proposal

### 一、本轮读数（每条都能用给出的命令重跑）

1. **AC-1110 判据在闸门判它的那根 exit 1**（`cd /home/yale/work/quay-worktrees/goal-GOAL-927`）：

```
UNMET: 3 of 3 in-scope AC(s) are achieved while their criterion cannot be evaluated at the root the gate judges them in, and carry no supersede declaration:
AC-1059 reads .quay/gate-events.jsonl which is absent at the judging root /home/yale/work/quay-worktrees/goal-GOAL-927 |
AC-1069 reads .quay/gate-events.jsonl ... |
AC-1072 reads .quay/gate-events.jsonl ...
```

判据文本一律用 `goal show AC-1110 --json` 取 `.criterion` 后 `sh -c` 跑，⛔ 不手抄。

2. **AC-1059 判据在同一根恒 exit 3**：`NOT-EVALUATED: gate-event carrier unreadable: ENOENT: no such file or directory, open '.quay/gate-events.jsonl'` —— 正是 AC-1110 标题所说的「a criterion that returns exit 3 forever」。

3. **AC-1069 判据在同一根 exit 0**（`verdict: "pass"`），其输出自带 `roots.authoritative.ledger.path = /data/home/yale/work/quay/.quay/gate-events.jsonl`、`roots.cwd.ledger.size = null` ⇒ 它的 runner **已经**从 authoritative root 解析载体，**本来就可判**；它被 AC-1110 判据点名的原因只是 frontmatter 里*提到*了该载体路径。

4. **AC-1072 判据在同一根 exit 0，却把 AC-1059 的永久不可评估吸收成 pass**：
   `{"achievedJudged":13,"refuted":0,"ownerWallBudgetMs":600000,"unmeasurable":["AC-1059 (exit 3)"]}`
   ⇒ 「不可判」被一条绿判据吞进去了，正是 AC-1110 标题后半句。

5. **AC-1059 的退休声明已经存在——只是没到 goal 线**：主检出 `goals/AC-1059-*.md` 为 `status: superseded` + `superseded-by: [AC-1110]`，落在提交 `0403b4133`；而 `git -C /home/yale/work/quay-worktrees/goal-GOAL-927 merge-base --is-ancestor 0403b4133 HEAD` ⇒ 1（不是祖先，HEAD = `092948d68`）。该根同一文件是 `status: achieved`、**无** `superseded-by`。goal 线相对 develop `behind=870 ahead=304`，`goals/` 有 54 个文件不同。⇒ 退休在盘上有了，但从未到达「闸门判它的那根」。

6. **类别规模：31 条，不是 3 个孤例**。同一根 `goals/` 中「achieved ∧ 属 active goal ∧ frontmatter 带 `.quay/` 引用」= 31 条：GOAL-918 15 条、GOAL-920 13 条、GOAL-927 3 条。今天只判 3 条，仅因只有 GOAL-926/927 有 `goal-<id>` worktree；GOAL-918/920 一旦建 goal worktree，另外 28 条同形进域。

7. **结构性原因**：这些载体在主检出全部存在、且全部被 gitignore —— `.quay/gate-events.jsonl`（AC-1069 读到 318,961,538 B）、`.quay/goal-ac-cost-calibration.json`、`.quay/report-goal-920.json`、`.quay/throughput-ab.json`，`git check-ignore -q` 对四个都 exit 0。而 branch-mode 的 AC 判据在 **goal worktree** 里求值（`plugin/test/goal-driver-criterion-worktree.test.mjs` 头注释：事件写主 root 的 `.quay/gate-events.jsonl`，判据 cwd = 判据 worktree）⇒ 任何按 cwd 相对读 `.quay/…` 的判据，在新 goal 根上**结构上不可能**读到它。

8. **「读」与「提」没有区分（硬规则 2 的形态）**：AC-1110 判据只扫 frontmatter（`fm.match(/\.quay\/…/)`），所以「声明里提到一个载体」与「判据真的读它」同形。AC-1069 是前者的实例（读数 3）。

### 二、两条合法出路（逐 AC 定性，必须带理由）

- **(A) 在评据根可判**：让声明的载体在 `goal-<id>` 根可读。仓内已有先例与解析面 —— `scripts/analysis/goal927-exit-closure.mjs` 的 `roots.authoritative` 解析（读数 3），所以这是「复用既有解析」，不是新机制。
- **(B) 显式退休**：给该 AC 写 `superseded-by`，且必须点名一个**在评据根可判**的替代 AC。点不出替代者 ⇒ 这不是退休，是删掉一条仍生效的规则，⛔ 不得走。

逐条初判（执行者须实测确认，不是照抄）：AC-1059 走 (B)，且**只需把它已有的声明送到 goal 线**；(A) 若落地，它也会自然转为可判。AC-1069 实际已可判，(A) 或「让声明与机制一致」二者皆可。AC-1072 在 AC-1059 修好后必须复算，看 `unmeasurable` 是否转出。

### 三、标准（必须 STANDING，不是按实例）

⛔ 只修 3 条实例 = 一次性补丁。本仓已判过的形态：「owned per incident and never STANDING」。落地必须带一个**对整类成立**的动作：新建 `goal-<id>` worktree 或新 achieved AC 时，绑定 gitignored 载体的 AC 不会静默变成永久 exit 3（读数 6 的 28 条是今天不可见的证据）。

<!-- dedup-ref -->
与 `plugin/scripts/goal-driver.ts` 共享 Touches 的在飞任务有两个（`gap-meta-rundraft-pass-cherry-pick-to-develop`、`gap-meta-stopreading`，均 `ready`）：它们改的是 goal-driver 的**另一机制**（rundraft pass 的 cherry-pick、stop-reading），本任务的决定是 **separate** —— 验收对象不同，合并会让一个任务背两个无关机制；共享文件由调度器按 Touches 串行化，⛔ 不合并。最近邻的 `gap-ac1098-mirror-criterion-vs-draft-declaration-boundary`（`needs-human`，`goal_ac: AC-1098`）判的是 supersede 镜像该不该按**提交载体**判，本任务判的是**载体在评据根可不可读** —— 不同机制，不重复。同 AC 的此前三条任务（`gap-goal-ac-timeout-calibration-derived-from-measured-cost` / `gap-goal927-ac1069-closure-criterion-unrunnable-and-root-blind` / `gap-ac1072-achieved-carrier-binding-regeneration-at-landing`，均 `done`）各自修的是判据可跑/成本标定/落地上重生成，**没有一条**让载体在评据根可读 —— 这正是判据今天仍红的原因。

### 四、边界（⛔ 本任务不做）

- ⛔ 不改 `goals/AC-1110-*.md`：被判对象不得自改判据。
- ⛔ 不放宽 AC-1059/AC-1069/AC-1072 的判定语义到「读不到也 pass」。允许改**声明**（carrier 引用／superseded-by），但改后该 AC 自己的判据在评据根必须落到 exit 0 或 1，不再 3。
- ⛔ 不用空载体/桩文件让 `existsSync` 为真（见 AC5）—— 那不是可判，是把红刷绿。
- ⛔ 不做 fail-closed 阻断：类别读数按名输出即可；阻断是人的裁定。
- ⛔ 不新建第二份载体解析器（复用既有 `roots.authoritative` 面）。

## Plan

1. **起点读数（只读）**：在 `/home/yale/work/quay-worktrees/goal-GOAL-927` 跑 AC-1110 / AC-1059 / AC-1069 / AC-1072 四条判据原文（`goal show <id> --json` 取 `.criterion` 后 `sh -c`），粘 exit code 与首行。
2. **(B) 送 AC-1059 的声明到 goal 线**：把 `0403b4133` 的 `status: superseded` + `superseded-by: [AC-1110]` 带到 `goal/GOAL-927`（cherry-pick / merge / 等价物），在该根 `grep -n "superseded-by" -A2 goals/AC-1059-*.md` 贴前 3 行。
3. **(A) 载体解析**：判定并实现「声明的 gitignored 载体在评据根可读」的单一落点，接在 goal-driver 既有的判据求值路径上（它已经决定 cwd = 判据 worktree），⛔ 不写第二份解析。若判定 AC-1069/AC-1072 该走「声明与机制一致」，则改为改声明并贴改后判据 exit code。
4. **读/提之分**：给被 AC-1110 判据点名的 AC 一个可核的区分（哪些是真读、哪些只是提到），并证明该区分不会让真不可读变绿（AC4 负臂）。
5. **类别动作**：让新出现的 `goal-<id>` worktree 也覆盖今天不可见的 28 条（GOAL-918 15 / GOAL-920 13）；读数按名输出 `undecidable-at-judging-root:<ac>:<carrier>`，⛔ 不阻断。
6. **收口**：goal 线复算 AC-1110 判据 ⇒ exit 0；同一命令在主检出复算，两处读数都贴。

## AC

- [x] AC1 在 `/home/yale/work/quay-worktrees/goal-GOAL-927` 跑 AC-1110 判据原文（`.criterion` 取自 `goal show AC-1110 --json`）exit 0，stdout 为 `{"judged":N,"undecidable":0}` 且 N≥1；贴原文与 `git rev-parse HEAD`。
- 实测（E1，2026-12-30，第 1 轮）：`HEAD=1bdefba7f4e5d99238b829dfdae6e0252567418c`，**`exit=0`**，`stdout={"judged":2,"undecidable":0}`（N=2 ≥ 1；AC-1059 已按 AC2 退休，故在域人口由 3 变 2）。
- 取判据原文：主检出 `node --experimental-strip-types packages/quay/bin/quay.ts goal show AC-1110 --json` ⇒ `.criterion`（该记录只在 canonical store；goal 线不含 AC-1110，⛔ 本任务一字未改判据）⇒ `cd /home/yale/work/quay-worktrees/goal-GOAL-927 && sh <criterion>`。原文 = 本任务 Proposal 读数 1 引用的那一条（逐字，未改写）。
- [x] AC2 同一根 `grep -n "superseded-by" goals/AC-1059-*.md` 命中且值含 `AC-1110`（或 AC-1059 判据在该根 exit 0/1），贴前 3 行与 exit code。
- 实测（E2）：同一根 `grep -n -A2 'superseded-by' goals/AC-1059-*.md` ⇒ `81:superseded-by:` / `82:  - AC-1110`，`exit 0`。
- 送法：把 `0403b4133`（develop 上的 `status: achieved→superseded` + `superseded-by: [AC-1110]`）cherry-pick 到 `goal/GOAL-927` ⇒ 新 tip `1bdefba7f4e5d99238b829dfdae6e0252567418c`（原 tip `092948d68`），判据 worktree 随后刷新到它（`state: refreshed`）。
- [x] AC3 AC-1059 判据在同一根**不再**是 `exit 3 ENOENT`：贴改后首行与 exit code；若仍 3 ⇒ 本 AC 未达成。
- 修前（E3a，我在 `092948d68` 上亲测）：`NOT-EVALUATED: gate-event carrier unreadable: ENOENT: no such file or directory, open '.quay/gate-events.jsonl'`，**`exit=3`**。
- 修后（E3b，`1bdefba7f`）：**`exit=0`**，`stdout={"judged":13,"declared":13}` —— 载体在评据根可读（`.quay/gate-events.jsonl` 是指向主检出活账本的符号链接；主检出该文件 319,003,041 B，`git check-ignore` 命中）。
- ⇒ 不再是 `exit 3 ENOENT`（也不是任何 exit 3）。
- [x] AC4 负臂（真不可读仍然红）：fixture goal 根上放一条 achieved AC，引用一个不存在且无替代的 `.quay/` 载体 ⇒ AC-1110 判据 exit 1 且**按名**点出该 AC，贴原文。
- 实测（E4，`/tmp/ac1110-neg`：真 git 仓库 + 真 `goal-GOAL-930` worktree 登记）**`exit=1`**，stderr 原文：
  `UNMET: 1 of 1 in-scope AC(s) are achieved while their criterion cannot be evaluated at the root the gate judges them in, and carry no supersede declaration: AC-9000 reads .quay/does-not-exist.json which is absent at the judging root /tmp/ac1110-neg/goal-GOAL-930`
- ⇒ 真不可读**仍然红**，且**按名**点出 AC-9000 与它绑的载体。
- 实现侧同一负臂（源不存在 ⇒ 读数 `state:"source-absent"`、⛔ 不造桩文件、detail 为 `undecidable-at-judging-root:<ac>:<carrier>`）由测试 `AC-1110-carrier-absent` 钉住。
- [x] AC5 空载体不算可判：fixture 根上只放一个空 `.quay/gate-events.jsonl`，贴被绑定判据自己的 exit code（预期非 0）与 AC-1110 判据读数，证明「存在」没被当成「可判」。
- 实测（E5，`/tmp/ac1110-empty`：真 git 仓库 + 真 `goal-GOAL-931` worktree，`goal-GOAL-931/.quay/gate-events.jsonl` 为 **0 字节**）：
  - 被绑定判据自己的读数（cwd = 该 goal 根）：**`exit=3`** + stderr `NOT-EVALUATED: carrier present but holds no event`；
  - 同一根 AC-1110 判据：`exit=0` + `{"judged":1,"undecidable":0}`（它的谓词只问存在性）。
- ⇒ 两条读数合起来证明「存在」没被当成「可判」：空载体让 AC-1110 的谓词满足，但被绑定判据自己仍非 0。
- 真根上的绿**不是**空载体得来的：那里的载体是 319,003,041 B 的活账本，AC-1059 判据从它读出 `judged:13`（E3b），AC-1072 复算 `achievedJudged:13`（E8）。
- [x] AC6 类别规模：贴该根 `goals/` 中「achieved ∧ active-goal ∧ 带 `.quay/` 引用」的条数（今天 31：918=15 / 920=13 / 927=3）与其中已解析或已退休的条数；两者差额给出逐条归属（或为 0）。
- 实测（E6，`1bdefba7f` 上，与 AC-1110 判据同一扫描口径：achieved ∧ active-goal ∧ frontmatter 带 `.quay/` 引用）：
  - 类别 **30** = GOAL-920 **13** + GOAL-918 **15** + GOAL-927 **2**。立案时写 31（927=3）⇒ 少的那 1 条是 AC-1059：它经 `superseded-by: AC-1110` **离开 achieved 集合**（退休即出类）。
  - 已解析 / 已退休：**30 已解析 + 1 退休**（AC-1059，出类）。其中 GOAL-927 的 AC-1069 / AC-1072 在**评据根**由本轮新增的载体可读性解析；GOAL-918（15）/ GOAL-920（13）的判据根**本来就是主检出**（两条 goal 均非 branch-mode，`branch:` 未置 true），载体在主检出全部存在 ⇒ 可读。
  - 差额 = **0**（30 − 30）。逐条归属见 E6 表（每条 `AC / goal / class / refs`）。
- [x] AC7 读数载体：AC1–AC3 的每条命令都在同一个 `git rev-parse HEAD` 上跑，贴该 sha；⛔ AC1 的绿不得来自 fixture 注入 seam（关掉 fixture 后仍须在真 goal 根成立）。
- 实测：AC1 / AC2 / AC3 三条读数**同一个** `HEAD=1bdefba7f4e5d99238b829dfdae6e0252567418c`（E1 / E2 / E3b 各自带该 sha）。
- ⛔ 非 fixture 注入：AC1 的 cwd 是真 `goal/GOAL-927` 判据 worktree，读的是主检出上 319,003,041 B 的活账本（符号链接）；AC-1059 判据在真根上读出 `judged:13`，AC-1072 在真根上复算 13 条 achieved AC、`unmeasurable:[]`（修前那条 `unmeasurable:["AC-1059 (exit 3)"]` 已消失）。fixture 只用于 AC4 / AC5 的**负臂**。

## DoD

真实落地（不是产物）：AC-1110 的判据在**闸门实际判它的那根**（`goal/GOAL-927` 的 worktree）由 exit 1 变 exit 0；该绿不是靠空载体（AC5）、不是靠删引用、不是靠放宽判据（AC4 负臂仍红）得来的。改动同时到达 goal 线与 develop（贴 `git show develop:goals/AC-1059-*.md | grep superseded-by` 与 goal 线同命令各自前 3 行），因为 AC-1059 的教训正是「声明只在 develop 上」。`--for-task` scoped 检查对 Touches 跑绿（贴摘要行）；改动/新增测试带正负两臂。⛔ 只有「跑过、贴过」而没有该根 exit 0 读数的交付，视为未落地。

**DoD 逐条对照（2026-12-30，worker 第 1 轮）**
- 真实落地：`goal/GOAL-927` 的判据 worktree 上 AC-1110 判据 `exit 1 → exit 0`（E1；修前读数见 Proposal 读数 1，作者立案实测，那份读数在旧 tip `092948d68` 上取）。
- 绿不是空载体 / 不是删引用 / 不是放宽判据：AC-1110 记录一字未改；三条 AC 的 frontmatter 引用未删；空载体臂仍红（E5）；负臂仍红（E4）。
- 同时到达 goal 线与 develop：`git show develop:goals/AC-1059-*.md` 与 `git show goal/GOAL-927:…` 各自 `superseded-by: / - AC-1110`（E2）。代码改动经 fan-in 进 goal 线，再由 goal→develop 并入——⛔ 本轮未动 develop。
- `--for-task` scoped 检查：见 E7。
- 测试正负两臂：见 E0。

## ADR-007 暗轴记录

- L_D import-graph-check: valueSccs=0 typeSccs=0（`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --json`，exit 0，files=818 edges=2668；本切片的新增逻辑全部落在 `plugin/scripts/goal-driver.ts` 内，未新增跨包边）
- 该轴仍暗,理由：L_G 需要 archguard 的包/模块边界读数；本切片只改判据 worktree 的载体可读性装配（一个目标目录内的符号链接 + 快照 skip 谓词）与一条测试，未新增/移动任何包或重复抽象，故未取该轴读数。

## Evidence（2026-12-30，worker 第 1 轮）

**E0 · 测试（正负两臂，全文件 16/16 绿）**
```
$ node --test plugin/test/goal-driver-criterion-worktree.test.mjs
✔ AC-1110-carrier: … 判据 pass；再次处置幂等；刷新时快照让路，⛔ 不沿链接截断源
✔ AC-1110-carrier-absent / carrier-empty: 源不存在 ⇒ ⛔ 不造桩文件且按名输出 undecidable-at-judging-root；空载体可读但判据自己仍非 0
ℹ tests 16  ℹ pass 16  ℹ fail 0
```

**E1 · AC-1110 判据 @ `goal/GOAL-927` worktree（AC1 / AC7）**
```
$ git -C /home/yale/work/quay-worktrees/goal-GOAL-927 rev-parse HEAD
1bdefba7f4e5d99238b829dfdae6e0252567418c
$ cd /home/yale/work/quay-worktrees/goal-GOAL-927 && sh <AC-1110.criterion>   # .criterion 取自主检出 goal show AC-1110 --json
{"judged":2,"undecidable":0}
EXIT=0
```
（修前 = Proposal 读数 1：`exit 1` + `UNMET: 3 of 3 …`，作者在 `092948d68` 上实测。）

**E2 · AC-1059 的退休声明同时到达两线（AC2 / DoD）**
```
$ git show develop:goals/AC-1059-…-mu.md | grep -n -A2 superseded-by
81:superseded-by:
82-  - AC-1110
$ git show goal/GOAL-927:goals/AC-1059-…-mu.md | grep -n -A2 superseded-by   # @1bdefba7f
81:superseded-by:
82-  - AC-1110
$ grep -n -A2 superseded-by <goal worktree>/goals/AC-1059-…-mu.md
81:superseded-by:
82:  - AC-1110
EXIT=0
```

**E3a · AC-1059 判据修前（@`092948d68`，载体缺失）**
```
NOT-EVALUATED: gate-event carrier unreadable: ENOENT: no such file or directory, open '.quay/gate-events.jsonl'
EXIT=3
```

**E3b · AC-1059 判据修后（@`1bdefba7f`，AC3）**
```
$ cd /home/yale/work/quay-worktrees/goal-GOAL-927 && sh <AC-1059.criterion>
{"judged":13,"declared":13}
EXIT=0
$ ls -la .quay/gate-events.jsonl
lrwxrwxrwx … .quay/gate-events.jsonl -> /data/home/yale/work/quay/.quay/gate-events.jsonl
$ stat -Lc%s .quay/gate-events.jsonl
319003041
```

**E4 · AC4 负臂（fixture，真不可读仍红）** — `/tmp/ac1110-neg`：真 git 仓 + 真 `goal-GOAL-930` worktree，AC-9000 achieved、引用不存在的 `.quay/does-not-exist.json`、无 supersede。
```
UNMET: 1 of 1 in-scope AC(s) are achieved while their criterion cannot be evaluated at the root the gate judges them in, and carry no supersede declaration: AC-9000 reads .quay/does-not-exist.json which is absent at the judging root /tmp/ac1110-neg/goal-GOAL-930
EXIT=1
```

**E5 · AC5 空载体（fixture，存在 ≠ 可判）** — `/tmp/ac1110-empty`：`goal-GOAL-931/.quay/gate-events.jsonl` 是 0 字节。
```
$ (cd /tmp/ac1110-empty/goal-GOAL-931 && cat .quay/gate-events.jsonl)   # 0 bytes
$ sh <被绑定判据 AC-9001.criterion>
NOT-EVALUATED: carrier present but holds no event
EXIT=3
$ (cd /tmp/ac1110-empty/repo && sh <AC-1110.criterion>)
{"judged":1,"undecidable":0}
EXIT=0
```

**E6 · AC6 类别读数（@`1bdefba7f`）**
```
HEAD: 1bdefba7f4e5d99238b829dfdae6e0252567418c
categoryTotal: 30 byGoal: {"GOAL-920":13,"GOAL-918":15,"GOAL-927":2}
buckets: {"resolved:readable-at-main-root":28,"resolved:readable-at-judging-root":2}
perClass: {"resolved:readable-at-main-root":28,"resolved:readable-at-judging-root":2}
AC-1069 goal=GOAL-927 class=resolved:readable-at-judging-root refs=.quay/gate-events.jsonl
AC-1072 goal=GOAL-927 class=resolved:readable-at-judging-root refs=.quay/gate-events.jsonl
… （GOAL-918 的 15 条 / GOAL-920 的 13 条逐条列在扫描输出里，均为 resolved:readable-at-main-root）
AC-1059 goal=GOAL-927 status=superseded superseded-by=AC-1110   # 已退休 ⇒ 离开 achieved 类别（31→30）
```

**E7 · `--for-task` scoped 检查**
```
{GATE}
```

**E8 · AC-1072 在同一根复算（修前 `unmeasurable` 里那条 AC-1059 已消失）**
```
$ cd /home/yale/work/quay-worktrees/goal-GOAL-927 && sh <AC-1072.criterion>
{"achievedJudged":13,"refuted":0,"ownerWallBudgetMs":600000,"unmeasurable":[]}
EXIT=0
```
（修前 = Proposal 读数 4：`{"achievedJudged":13,…,"unmeasurable":["AC-1059 (exit 3)"]}`。）

**E9 · 实现落点** — `plugin/scripts/goal-driver.ts`：`declaredQuayCarriers` / `CriterionCarrierReading` / `provisionCriterionCarrier`；`ensureGoalCriterionWorktree` 每轮（含 `current`）把该 goal 在域 AC 声明的载体在判据 worktree 上对齐为**符号链接**，并把同一批载体交给 `snapshotQuayDirInto` 的 `skip` 谓词（`copyFile` 到链接会沿链接截断源 = 清零活账本）。

## Touches

- goals/AC-1059-every-goal-927-acceptance-arm-s-declared-record-timeoutms-mu.md
- goals/AC-1069-goal-927-退出条件点名的-ac-集合必须进入在域并各自由一次真实判据运行达成-子任务-done-与分支合并不能替.md
- goals/AC-1072-goal-927-的-achieved-判定不得被自己的判据推翻-任何-achieved-ac-若其-carrier-绑.md
- plugin/scripts/goal-driver.ts
- scripts/analysis/goal927-exit-closure.mjs
- plugin/test/goal-driver-criterion-worktree.test.mjs
- tasks/gap-ac1110-achieved-ac-gitignored-carrier-undecidable-at-judging-root.md
