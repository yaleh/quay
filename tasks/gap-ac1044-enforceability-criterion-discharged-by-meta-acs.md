---
id: gap-ac1044-enforceability-criterion-discharged-by-meta-acs
title: AC-1044 的 enforceable-AC 判据被它自己的元 AC 满足（GOAL-926 读作 unenforceable:0 /
  exit 0，与 expect 的 exit 1 相反），且 store 无法定位时抛栈退出 1 而不是 3。修：enforcement 只取 GOAL
  正文 `## 退出条件` 点名的 AC（区间 AC-1033..AC-1041 展开为 9）+ 根解析 try/catch 落 exit 3（⛔ 不用
  process.cwd() 当 store 根），并新增常驻测试钉住红/绿/未评估三臂
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1044
---
**type:** proposal

## Proposal

**结论**：AC-1044 的 criterion 今天**不是测量**，两处分别违反硬规则 4b 与 3b：

① **enforcement 身份**：它把「任何 `goal: GOAL-926` 的 AC」都算作 enforcement ⇒ 三条只测量这条规则本身的元 AC（`AC-1042` achieved / `AC-1043` active / `AC-1044` active）就足以让它 `exit 0`，而 GOAL-926 正文 `## 退出条件` 声明的 9 条域 AC（`AC-1033..AC-1041`）**全部 draft**。它自己的 `expect` 却写着「exit 1 today, naming GOAL-926」。⇒ 判据被一个只测量它自己的机制弄绿。
② **store 无法定位时 exit 1 而不是 3**：非 git 目录下 `execFileSync('git', …)` 抛出未捕获异常 ⇒ 进程以 **exit 1 + Node 栈**退出，与「某 goal 没有可执行退出条件」共用同一个退出码。`expect` 要求 exit 3。

### 一、读数 A：判据在真实评价根上 `pass`，与自己的 expect 相反

`node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1044 --json`（2026-12-21T17:49:24.581Z，逐字）：

    "verdict": "pass", "reason": "acceptance passed (exit 0)",
    "payload": { "evaluationRoot": "/data/home/yale/work/quay-worktrees/goal-GOAL-926",
                 "treeSha": "7945c92b8c4f4e0c36e2c41edf3aac45f0b5ec1e" }

同一段 criterion 从主检出 cwd 跑：`{"source":"/data/home/yale/work/quay","activeGoals":4,"unenforceable":0}`，`EXIT=0`。⇒ 根解析（`git rev-parse --path-format=absolute --git-common-dir`）**已经正确**（两个 checkout 都指向权威 store `/data/home/yale/work/quay`）；坏的不是取证范围，是 **enforcement 身份**。

### 二、读数 B：GOAL-926 的可执行退出条件是 0/9，被 3 条元 AC 冒充

主检出 `goals/`（权威）GOAL-926 名下 12 条 AC 的 status：

    AC-1033..AC-1041  draft (9 条)
    AC-1042 achieved   AC-1043 active   AC-1044 active

GOAL-926 正文 `## 退出条件`（逐字）：`AC-1033..AC-1041 全部 achieved；…`

把 enforcement 收窄成「GOAL 正文点名的那些 id（区间展开）」后，同一段判据（本回合实跑）：

    store=/data/home/yale/work/quay activeGoals=4
    declared per goal: GOAL-918=0, GOAL-920=0, GOAL-923=1, GOAL-926=9
    BAD: GOAL-926: 0 of 9 declared exit-condition AC(s) are active/achieved
    EXIT=1

⇒ 这正是 `expect` 要求的读数（exit 1，逐字点名 GOAL-926）。

### 三、读数 C：store 解析不出来时抛栈退出 1（不是 3）

在 `mktemp -d` 的非 git 目录里跑同一段 criterion：

    fatal: not a git repository (or any of the parent directories): .git
    … Node.js v24.21.0
    EXIT=1

`execFileSync` 的未捕获异常 ⇒ 退出码 1，与「GOAL 没有可执行退出条件」同形。

### 四、负控制：谓词既不是恒真，也不是恒假

- 收窄后 GOAL-918 / GOAL-920（正文退出条件不含 AC id ⇒ 回落「任何 naming AC」规则）与 GOAL-923（声明 `AC-1004`，它 active）**都仍然合格**（`declared per goal` 一行即读数）⇒ 收窄不会把别的 goal 弄红。
- 同一段收窄判据在 GOAL-926 上 exit 1 ⇒ 它能区分。
- 元 AC 不充当 enforcement 的独立臂见 `## AC` 第 4 条（hermetic 夹具红/绿两臂）。

### 五、修法（三点，不新增 shipped 脚本）

1. **enforcement 身份**：从 GOAL 正文抽 `## 退出条件` 段，抽其中所有 AC id 并**展开区间**（`AC-1033..AC-1041` ⇒ 9 个 id；`AC-9001..AC-9002` ⇒ 2）；enforcement = 这些 id 中 status ∈ {active, achieved} 的条数。正文不含 AC id 时回落「任何 naming AC」，但 **reason 必须写明用了哪条规则**（⛔ 不许静默放宽，硬规则 3b）。
2. **store 无法定位 ⇒ 3**：`git rev-parse` 外层 try/catch；失败、`<root>/goals` 不存在或读不出、`activeGoals === 0` ⇒ `console.error('NOT-EVALUATED: …')` + `process.exit(3)`；⛔ 不得以未捕获异常退出 1，⛔ 不得以 0 冒充「没有违反」。
3. **`expect` 随 criterion 一起写清规则**：声明「enforcement 只取 GOAL 正文 `## 退出条件` 点名的 AC（区间展开）；正文不点名时回落任何 naming AC 且 reason 写明；store 无法定位 ⇒ 3」——使「exit 1 today, naming GOAL-926」**可从文本推出**，而不是一条无法从 criterion 推出的断言。

### 六、边界（明确不做）

- ⛔ 不改 `goals/AC-1042-*` / `goals/AC-1043-*`（兄弟任务的对象；`supersedes` 只声明替换，退役/重锚 AC-1042 是人的决定）。
- ⛔ 不改 GOAL-926 正文（另一任务的对象）。
- ⛔ 不为了让它变绿而激活任何 AC、不 `--force`、不新增元 AC。修后 AC-1044 变红是**正确读数**；它变绿只能来自 `AC-1033..AC-1041` 各自的载体真实落地。

<!-- dedup-ref -->
机制去重：本任务之前**没有任何任务**承接 AC-1044（`for f in tasks/*.md; do grep -m1 '^goal_ac:' $f; done | grep AC-1044` ⇒ 零命中）。两条相邻任务对象不同：`gap-ac1042-enforceability-criterion-reads-wrong-store`（done，`goal_ac: AC-1042`）改 **AC-1042 记录**的 criterion 并新增 `packages/quay/test/goal-ac-enforceability-criterion.test.mjs`；`gap-ac1043-red-arm-fixture-not-canonical-store`（ready，`goal_ac: AC-1043`）改 **AC-1043 记录**的 criterion 并新增 `packages/quay/test/goal-ac1043-red-arm.test.mjs`。本任务改**第三条记录** `goals/AC-1044-…md` 的 criterion/expect 并新增**第三个**测试文件 `packages/quay/test/goal-ac1044-canonical-store.test.mjs`。`task-granularity-advice.ts` 对上述 Touches 返回 `peers: []`、`mentions: []`、`substantiveInputs: []`，无 merge 候选（three records, three independent acceptance surfaces）。

## AC

- [x] `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1044 --json` 返回 `"verdict": "fail"`，`reason` 含 `GOAL-926` 与 `0 of 9`（⛔ 不得是 `pass`；⛔ 不得是 `not-evaluated`）；同一段 criterion 以 cwd = 主检出 `/data/home/yale/work/quay` 与 cwd = `/data/home/yale/work/quay-worktrees/goal-GOAL-926` 各跑一次，读到的 `store` 都是 `/data/home/yale/work/quay` 且都 exit 1
- [x] store 无法定位 ⇒ exit **3**（⛔ 不是 1、⛔ 不是 0）：在 `mktemp -d` 的**非 git** 目录里跑 AC-1044 的 criterion，退出码为 3 且 stderr 含 `NOT-EVALUATED`；不得出现 Node 未捕获异常栈
- [x] 区间展开有独立断言：新增 `packages/quay/test/goal-ac1044-canonical-store.test.mjs`（首行 `// @test-group product`），把 GOAL-926 正文 `## 退出条件` **逐字**复制进 fixture 后，判据报 `0 of 9`（9 = `AC-1033..AC-1041` 展开数）；负臂把区间写成 `AC-9001..AC-9002` ⇒ 报 `0 of 2`（⛔ 不得静默回落到「任何 naming AC」）；`node --experimental-strip-types --test packages/quay/test/goal-ac1044-canonical-store.test.mjs` 退出码 0
- [x] 元 AC 不能充当 enforcement：hermetic git 夹具中 goal 正文声明 `AC-9001..AC-9002`、store 里只有该 goal 自己的元 AC（`AC-9003`）为 active ⇒ criterion exit 1（红臂）；同夹具把 `AC-9001` 置 active ⇒ exit 0（正臂）；两臂同落该测试文件，退出码 0
- [x] 判据文本取自记录、不重打：测试用 `readGoalRecord(REPO_ROOT, "AC-1044")`（`packages/quay/src/goal-merge.ts`）取 criterion 并**执行**它（⛔ 不在测试里重抄一份 criterion 实现）；`grep -c 'readGoalRecord' packages/quay/test/goal-ac1044-canonical-store.test.mjs` ≥1，且该文件不含 shipped 文本的独有片段（`grep -c 'unenforceable' packages/quay/test/goal-ac1044-canonical-store.test.mjs` = 0）
- [x] 记录改动在文件里可查：`goals/AC-1044-*.md` 的 `criterion` 含 `## 退出条件` 段抽取与区间展开（`grep -c '退出条件' goals/AC-1044-*.md` ≥1）、含 try/catch 的 not-evaluated 守卫（`grep -c 'NOT-EVALUATED' goals/AC-1044-*.md` ≥1），`expect` 含 `declared` 与 `exit 3` 两项语义

## DoD

- 生产实测（非夹具）：本任务 worktree 里 `quay goal gate AC-1044 --json` ⇒ `"verdict": "fail"` 且 `reason` 逐字点名 `GOAL-926` / `0 of 9`，`payload.evaluationRoot = /data/home/yale/work/quay-worktrees/goal-GOAL-926`；改动前该命令是 `pass`（§一 的对照已留）。
- `git show develop:goals/AC-1044-an-active-goal-s-enforceability-must-be-decided-against-the.md` 含新的 enforcement 收窄 + 区间展开 + not-evaluated 守卫；`git show develop:packages/quay/test/goal-ac1044-canonical-store.test.mjs` 存在；scoped 门 `bash scripts/test.sh --for-task gap-ac1044-enforceability-criterion-discharged-by-meta-acs` 退出码 0。
- **负控制①（不是恒绿回显）**：把测试里红臂的期望 `1` 临时改成 `0` 重跑 ⇒ 测试必须变红；复原后重跑绿。
- **负控制②（未改写兄弟记录）**：`git diff --name-only develop...HEAD -- 'goals/AC-1042-*' 'goals/AC-1043-*' 'goals/GOAL-926-*'` 为空。
- ⛔ 不以任何方式把 AC-1044 弄绿：不 `--force` 激活 AC、不新增元 AC、不放宽 `expect`。GOAL-926 转绿只能来自 `AC-1033..AC-1041` 各自载体真实落地（各自任务承接，本任务不代写）。
- 该轴仍暗,理由: 本任务只改一条 goal 记录的 criterion/expect 文本并新增一个测试文件（只 import 既有 `readGoalRecord` / `parseFrontmatter`，无新增生产模块、无新增依赖边），因此 L_D/L_G 不因本改动而移动、也无从由它测量。

## Touches

- `goals/AC-1044-an-active-goal-s-enforceability-must-be-decided-against-the.md`
- `packages/quay/test/goal-ac1044-canonical-store.test.mjs`
- `tasks/gap-ac1044-enforceability-criterion-discharged-by-meta-acs.md`
