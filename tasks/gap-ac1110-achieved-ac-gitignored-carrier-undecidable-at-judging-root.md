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
goal_ac: AC-1110
---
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

- [ ] AC1 在 `/home/yale/work/quay-worktrees/goal-GOAL-927` 跑 AC-1110 判据原文（`.criterion` 取自 `goal show AC-1110 --json`）exit 0，stdout 为 `{"judged":N,"undecidable":0}` 且 N≥1；贴原文与 `git rev-parse HEAD`。
- [ ] AC2 同一根 `grep -n "superseded-by" goals/AC-1059-*.md` 命中且值含 `AC-1110`（或 AC-1059 判据在该根 exit 0/1），贴前 3 行与 exit code。
- [ ] AC3 AC-1059 判据在同一根**不再**是 `exit 3 ENOENT`：贴改后首行与 exit code；若仍 3 ⇒ 本 AC 未达成。
- [ ] AC4 负臂（真不可读仍然红）：fixture goal 根上放一条 achieved AC，引用一个不存在且无替代的 `.quay/` 载体 ⇒ AC-1110 判据 exit 1 且**按名**点出该 AC，贴原文。
- [ ] AC5 空载体不算可判：fixture 根上只放一个空 `.quay/gate-events.jsonl`，贴被绑定判据自己的 exit code（预期非 0）与 AC-1110 判据读数，证明「存在」没被当成「可判」。
- [ ] AC6 类别规模：贴该根 `goals/` 中「achieved ∧ active-goal ∧ 带 `.quay/` 引用」的条数（今天 31：918=15 / 920=13 / 927=3）与其中已解析或已退休的条数；两者差额给出逐条归属（或为 0）。
- [ ] AC7 读数载体：AC1–AC3 的每条命令都在同一个 `git rev-parse HEAD` 上跑，贴该 sha；⛔ AC1 的绿不得来自 fixture 注入 seam（关掉 fixture 后仍须在真 goal 根成立）。

## DoD

真实落地（不是产物）：AC-1110 的判据在**闸门实际判它的那根**（`goal/GOAL-927` 的 worktree）由 exit 1 变 exit 0；该绿不是靠空载体（AC5）、不是靠删引用、不是靠放宽判据（AC4 负臂仍红）得来的。改动同时到达 goal 线与 develop（贴 `git show develop:goals/AC-1059-*.md | grep superseded-by` 与 goal 线同命令各自前 3 行），因为 AC-1059 的教训正是「声明只在 develop 上」。`--for-task` scoped 检查对 Touches 跑绿（贴摘要行）；改动/新增测试带正负两臂。⛔ 只有「跑过、贴过」而没有该根 exit 0 读数的交付，视为未落地。

## Touches

- goals/AC-1059-every-goal-927-acceptance-arm-s-declared-record-timeoutms-mu.md
- goals/AC-1069-goal-927-退出条件点名的-ac-集合必须进入在域并各自由一次真实判据运行达成-子任务-done-与分支合并不能替.md
- goals/AC-1072-goal-927-的-achieved-判定不得被自己的判据推翻-任何-achieved-ac-若其-carrier-绑.md
- plugin/scripts/goal-driver.ts
- scripts/analysis/goal927-exit-closure.mjs
- plugin/test/goal-driver-criterion-worktree.test.mjs
- tasks/gap-ac1110-achieved-ac-gitignored-carrier-undecidable-at-judging-root.md
