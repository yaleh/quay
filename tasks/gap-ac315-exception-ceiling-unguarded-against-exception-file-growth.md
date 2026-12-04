---
id: gap-ac315-exception-ceiling-unguarded-against-exception-file-growth
title: AC-315 二次回归（exceptionLines 7490→7636）：例外文件被合法增长 +145 行顶破固定上限，且上限从未接入
  suite 断言——减回 ≤7500 并把第三轴接进 sh-census-check.test.mjs
status: ready
labels:
  - gap
  - defect
  - mechanism
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-315
---
## Finding

**判据此刻为假（本轮两次独立复跑，逐字非引述）**：cwd = 主检出 `/data/home/yale/work/quay`，把 `goals/AC-315-*.md` 的 `criterion` 逐字跑两次 ⇒ 两次 **exit 1**，stderr 逐字相同：

```
CAUSE=exception-list-grew — exceptionLines=7636 >7500（例外清单被拿来逃棘轮）
CAUSE=sh-ratchet-violated-or-not-evaluated — shell 层棘轮回升/例外清单增长，或 census 未评估
```

census 本体 `node --experimental-strip-types plugin/scripts/sh-census-check.ts --json` 逐字读数：`evaluated:true`、`verdict.ok:true`、`verdict.over:[]`、`verdict.baselineRaised:[]`、`totals.exceptionLines = 7636`。⇒ 两条【仅降不升】的棘轮轴本身没回升；破的是判据第三段的固定上限 `totals.exceptionLines ≤ 7500`。

**7 个例外文件逐行**（census `files[].exception===true` 的 `codeLines`；对照值 = 上一轮修复 `0f839f56a` 落地后的读数 7490）：

| 文件 | 本轮 codeLines | `0f839f56a` 后 |
|---|---|---|
| plugin/scripts/verify-deliver-coldstart.sh | **6284** | 6283 |
| plugin/scripts/supervisor-observe.sh | 297 | 297 |
| plugin/scripts/process-budget.sh | **352** | 207 |
| plugin/scripts/send-keys-reliable.sh | 194 | 194 |
| plugin/scripts/supervisor-deliver.sh | 192 | 192 |
| plugin/scripts/supervisor-preempt.sh | 171 | 171 |
| plugin/scripts/supervisor-bus.sh | 146 | 146 |
| **合计** | **7636** | **7490** |

⇒ 增量 = +146 = `process-budget.sh` **+145** + `verify-deliver-coldstart.sh` **+1**。

### 根因（按位置，用检查器自己的 `countCodeLines` 逐提交读数）

- `plugin/scripts/process-budget.sh`：`git show 152e3affc^:…` ⇒ **207**；`git show 152e3affc:…` ⇒ **352**；`HEAD` 与 `develop` 均 **352**。引入点 = `152e3affc`（2026-11-06，"process-budget: count a live worker tree, and separate \"starting\" from \"hung\""，`git show --stat`：`plugin/scripts/process-budget.sh | 462 ++++…` → `363 insertions(+), 99 deletions(-)`；所属任务 `gap-process-budget-in-use-undercounts-real-test-load`）。这 145 行是**真逻辑**（tree-liveness / starting≠hung / `/proc/<pid>/stat` starttime age / count identity），不是可删的死行——块扫描实测该文件 **0 个 ≥6 行的重复窗口**。
- `plugin/scripts/verify-deliver-coldstart.sh`：`fc31ee5d7^` ⇒ 6283；`fc31ee5d7` ⇒ 6284（2026-10-29 perf 提交，`7 ++++++-`）；`HEAD` 6284。
- 恒等式：**7490 + 145 + 1 = 7636**。

### 为什么上一轮修复没守住（这是第二次回归，故本条不是重复立案）

`gap-ac315-exceptionlines-over-fixed-ceiling-by-coldstart-fixture-line`（**done**）在 `0f839f56a` 把 7516 真减债到 **7490**，但：

1. **余量只有 10 行**（7500−7490，占上限 0.13%）。一次例行 +1 行（`fc31ee5d7`）即推到 7491，再一个 +145 行（`152e3affc`）直接顶破。
2. **上限在 suite 侧根本没有守卫**。GOAL-026 正文逐字声称「主防线在同步侧：`sh-census-check` 的真实仓库读数已由 `plugin/test/sh-census-check.test.mjs` 断言并随 suite 运行，回升在 fan-in 那一刻就变红」。**按位置核，这句只对两条 shrink-only 轴成立，对 `exceptionLines` 不成立**：该测试文件里 `exceptionLines` 只有三处断言（`:333` 测试标题、`:339` `>0`、`:341-345` `exceptionLines == Σ exception files codeLines` 的恒等式），`grep -c '7500' plugin/test/sh-census-check.test.mjs` = **0**（`0f839f56a` 与当前 HEAD 均 0）。⇒ 例外文件 +145 行时，scoped gate 与全量 suite **全绿**，唯一会报红的只有 goal-driver 的判据，延迟数周。
3. 因此这个上限是「一个没有主人的全局和」：改 `process-budget.sh` 的 worker 不会、也无法在它自己的门里看到「我刚吃掉了别人的预算」。

<!-- dedup-ref -->
**与已关任务的溯源（⛔ 非合并、⛔ 非关系边声索）**：`gap-ac315-exceptionlines-over-fixed-ceiling-by-coldstart-fixture-line`（done）处理同一常量在 7501/7516 时的**第一次**回归，落点是「把 `verify-deliver-coldstart.sh` 减回 7490」；本条处理**第二次**回归，且机制多一半：**上限未接入 suite**（上一次修复只减行、没建守卫，这正是它没守住的原因）。决定 = **separate**。`task-granularity-advice.ts` 对同一组 Touches 的读数为 `peers: []` / `mentions: []`，无并行损失。

## Requested action

1. **把 `totals.exceptionLines` 降回 ≤7500（硬要求，至少 −136）**，通过**真正减少例外文件的有效行**达成；目标 **≤7490**（恢复余量）。⛔ 注释不算有效行（census 已剔空行与纯注释行），删注释对读数零作用。
   已验证的减债线索（`verify-deliver-coldstart.sh`，块扫描：18 个重复的 ≥6 行窗口，覆盖 98 个有效行 / 120 个多余出现行）：
   - 三段近乎相同的 fail-closed 字段校验（`write_ac207_record` / `write_ac239_record` / `write_ac248_record`，约 `:1061-1067`、`:1086-1092`、`:2912` 各一份）⇒ 抽成一个共享谓词，每份省约 9 行；
   - `driver start --kind promotion` + rc 捕获三份重复（`:1855-1857`、`:3906-3908`、`:4380-4382`）⇒ 抽一个 helper。
   `process-budget.sh` 无重复窗口，其 +145 是真逻辑：⛔ 不得靠删 liveness/unknown 分类来凑数；若在它身上减行，只能折叠真正冗余的表达式。
2. **把上限接进 suite（让 GOAL-026 那句「主防线在同步侧」对第三条轴也为真）**：在 `plugin/test/sh-census-check.test.mjs` 的真实仓库断言区加一条 `totals.exceptionLines <= 7500`（7500 以具名常量出现，注释点名 `goals/AC-315-*.md` 的 `criterion` 为出处；降低 goal 常量是安全方向，抬高被本条禁止）。为确保该断言**能取假**，把它抽成一个可独立调用的小谓词，并在同一文件里加一个负控：喂 `{exceptionLines: 7501}` ⇒ 必须抛。
3. **⛔ 三条禁止路径（与上一轮同一组，正是 AC-315 要防的逃逸）**：① 改 `goals/AC-315-*.md` 的 criterion 常量 `7500`；② 改 `plugin/sh-census-exceptions.txt`（增删条目或理由）；③ 抬高任何 census 基线（`plugin/sh-census-baseline.json` 等）。
4. **负控**：`bash plugin/scripts/verify-deliver-coldstart.sh --selfcheck` exit 0；`node --test plugin/test/verify-deliver-coldstart.test.mjs` 全绿；若改了 `process-budget.sh` ⇒ `node --test plugin/test/process-budget-liveness.test.mjs` 全绿；`node --test plugin/test/sh-census-check.test.mjs` 全绿。
5. **重跑 AC-315 判据本体，直到 exit 0。**

## AC

- [ ] AC1 改前读数（两次独立复跑，可假）：criterion 两次均 exit 1，stderr 含 `CAUSE=exception-list-grew — exceptionLines=7636 >7500`；贴 census 的 `evaluated` / `verdict.ok` / `verdict.over` / `verdict.baselineRaised` / `totals.exceptionLines`，以及 7 个例外文件 codeLines 表（合计 7636）。
- [ ] AC2 根因按位置 + 可核计数：贴 `git show --stat 152e3affc -- plugin/scripts/process-budget.sh` 与 `git show --stat fc31ee5d7 -- plugin/scripts/verify-deliver-coldstart.sh`，以及 `countCodeLines` 读数：process-budget 207@`152e3affc^` → 352@`152e3affc`（HEAD/develop 同 352），vdc 6283@`fc31ee5d7^` → 6284@`fc31ee5d7`；给出 `7490+145+1=7636`。
- [ ] AC3 上一轮为何没守住（机制读数，非说法）：贴 `grep -c '7500' plugin/test/sh-census-check.test.mjs` 在两个提交（`0f839f56a`、HEAD）上的读数（均为 0），并列出该文件 `exceptionLines` 的三处既有断言（`:333`/`:339`/`:341`）⇒ 上限不在 suite 的断言集内。
- [ ] AC4 修复后判据（能取假）：criterion 逐字 **exit 0**；贴 census `totals.exceptionLines`（须 ≤7500，目标 ≤7490）与 7 文件表。
- [ ] AC5 新守卫能取假（负控）：`node --test plugin/test/sh-census-check.test.mjs` 全绿，其中 ①真实仓库断言通过、②喂 `7501` 的负控按预期失败；贴两段输出（含负控断言抛出的逐字）。
- [ ] AC6 减行未弄坏行为（负控逐字）：`bash plugin/scripts/verify-deliver-coldstart.sh --selfcheck` exit 0 的尾部；`node --test plugin/test/verify-deliver-coldstart.test.mjs` 的 pass 计数；若动过 `process-budget.sh`，`node --test plugin/test/process-budget-liveness.test.mjs` 的 pass 计数。
- [ ] AC7 未走禁止路径（负控）：`git show --stat <fix-commit>` 中**不出现** `goals/AC-315-*.md`、`plugin/sh-census-exceptions.txt`、`plugin/sh-census-baseline.json`；贴该 `--stat`。

## DoD

- 主检出上 `node --experimental-strip-types plugin/scripts/sh-census-check.ts --json` 逐字报 `totals.exceptionLines ≤ 7500`，且 AC-315 判据本体（`goals/AC-315-*.md` 的 criterion 逐字）**exit 0**——真检查器在真实仓库根读出，⛔ 不是 fixture。
- 减行落在例外文件本体并**合入 develop**：`git show develop:plugin/scripts/verify-deliver-coldstart.sh` 用 `countCodeLines` 读数 ≤ 本轮值，且 `git merge-base --is-ancestor <fix-commit> develop` exit 0。
- **上限已进入 suite**：`plugin/test/sh-census-check.test.mjs` 的真实仓库断言含 `exceptionLines ≤ 7500`，且其负控（喂 7501）确实失败——这是让「下一次 +1 行在 fan-in 就变红」为真的落地，⛔ 不是只把数字改小。
- 禁止路径三者在 `git show <fix-commit>` 里均不出现；负控（`--selfcheck` / 两个 test 文件）逐字入 `## Evidence`。

## Touches

- plugin/scripts/verify-deliver-coldstart.sh
- plugin/scripts/process-budget.sh
- plugin/test/sh-census-check.test.mjs
- plugin/test/verify-deliver-coldstart.test.mjs
- plugin/test/process-budget-liveness.test.mjs
- tasks/gap-ac315-exception-ceiling-unguarded-against-exception-file-growth.md