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
depends_on:
  - gap-build-dist-missing-gomemlimit-unbounded-esbuild-service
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

- [x] AC1 改前读数（两次独立复跑，可假）：criterion 两次均 exit 1，stderr 含 `CAUSE=exception-list-grew — exceptionLines=7636 >7500`；贴 census 的 `evaluated` / `verdict.ok` / `verdict.over` / `verdict.baselineRaised` / `totals.exceptionLines`，以及 7 个例外文件 codeLines 表（合计 7636）。
- [x] AC2 根因按位置 + 可核计数：贴 `git show --stat 152e3affc -- plugin/scripts/process-budget.sh` 与 `git show --stat fc31ee5d7 -- plugin/scripts/verify-deliver-coldstart.sh`，以及 `countCodeLines` 读数：process-budget 207@`152e3affc^` → 352@`152e3affc`（HEAD/develop 同 352），vdc 6283@`fc31ee5d7^` → 6284@`fc31ee5d7`；给出 `7490+145+1=7636`。
- [x] AC3 上一轮为何没守住（机制读数，非说法）：贴 `grep -c '7500' plugin/test/sh-census-check.test.mjs` 在两个提交（`0f839f56a`、HEAD）上的读数（均为 0），并列出该文件 `exceptionLines` 的三处既有断言（`:333`/`:339`/`:341`）⇒ 上限不在 suite 的断言集内。
- [x] AC4 修复后判据（能取假）：criterion 逐字 **exit 0**；贴 census `totals.exceptionLines`（须 ≤7500，目标 ≤7490）与 7 文件表。
- [x] AC5 新守卫能取假（负控）：`node --test plugin/test/sh-census-check.test.mjs` 全绿，其中 ①真实仓库断言通过、②喂 `7501` 的负控按预期失败；贴两段输出（含负控断言抛出的逐字）。
- [x] AC6 减行未弄坏行为（负控逐字）：`bash plugin/scripts/verify-deliver-coldstart.sh --selfcheck` exit 0 的尾部；`node --test plugin/test/verify-deliver-coldstart.test.mjs` 的 pass 计数；若动过 `process-budget.sh`，`node --test plugin/test/process-budget-liveness.test.mjs` 的 pass 计数。
- [x] AC7 未走禁止路径（负控）：`git show --stat <fix-commit>` 中**不出现** `goals/AC-315-*.md`、`plugin/sh-census-exceptions.txt`、`plugin/sh-census-baseline.json`；贴该 `--stat`。

## DoD

- 主检出上 `node --experimental-strip-types plugin/scripts/sh-census-check.ts --json` 逐字报 `totals.exceptionLines ≤ 7500`，且 AC-315 判据本体（`goals/AC-315-*.md` 的 criterion 逐字）**exit 0**——真检查器在真实仓库根读出，⛔ 不是 fixture。
- 减行落在例外文件本体并**合入 develop**：`git show develop:plugin/scripts/verify-deliver-coldstart.sh` 用 `countCodeLines` 读数 ≤ 本轮值，且 `git merge-base --is-ancestor <fix-commit> develop` exit 0。
- **上限已进入 suite**：`plugin/test/sh-census-check.test.mjs` 的真实仓库断言含 `exceptionLines ≤ 7500`，且其负控（喂 7501）确实失败——这是让「下一次 +1 行在 fan-in 就变红」为真的落地，⛔ 不是只把数字改小。
- 禁止路径三者在 `git show <fix-commit>` 里均不出现；负控（`--selfcheck` / 两个 test 文件）逐字入 `## Evidence`。

## Evidence

fix-commit = `ac61b14f4`（分支 `task/gap-ac315-exception-ceiling-unguarded-against-exception-file-growth`，from `develop` b69693f8b）。

### 减债手段（为什么这不是「换个文件藏行」）

`exceptionLines` 的 −211 全部来自 `verify-deliver-coldstart.sh` 里 **`ac_record_schema_report()` 内嵌的那段 256 行 `python3 … <<'PY'` 程序**：它搬进 `plugin/scripts/ac-record-schema-report.py`，shell 函数只剩 5 行薄壳（argv 与 exit 0/1/3 逐字保持）。这正是 census 存在的方向——「shell 文件其实是程序」→ 程序搬出去，`.sh` 回归胶水（同 `capability-catalog.sh` 把 10 张声明表搬进 JSON 后的 14 行薄入口先例）。**两条棘轮轴零变化**：`embeddedInterpreterLines` 6578（改前 6578）、`duplicateCopies` 0、`verdict.baselineRaised` 为空、基线文件未被改动。

### AC1 — 改前读数（两次独立复跑，均 exit 1）

```
$ bash .quay/ac315-before-criterion.sh   # cwd=/data/home/yale/work/quay，criterion 逐字
=== RUN 1 ===
CAUSE=exception-list-grew — exceptionLines=7636 >7500（例外清单被拿来逃棘轮）
CAUSE=sh-ratchet-violated-or-not-evaluated — shell 层棘轮回升/例外清单增长，或 census 未评估
EXIT=1
=== RUN 2 ===
CAUSE=exception-list-grew — exceptionLines=7636 >7500（例外清单被拿来逃棘轮）
CAUSE=sh-ratchet-violated-or-not-evaluated — shell 层棘轮回升/例外清单增长，或 census 未评估
EXIT=1
```

census 改前逐字：`evaluated: true` / `verdict.ok: true` / `verdict.over: []` / `verdict.baselineRaised: []` / `totals.exceptionLines: 7636`。7 文件表：

```
plugin/scripts/process-budget.sh 352
plugin/scripts/send-keys-reliable.sh 194
plugin/scripts/supervisor-bus.sh 146
plugin/scripts/supervisor-deliver.sh 192
plugin/scripts/supervisor-observe.sh 297
plugin/scripts/supervisor-preempt.sh 171
plugin/scripts/verify-deliver-coldstart.sh 6284
SUM: 7636
```

### AC2 — 根因（按位置 + 检查器自己的 `countCodeLines`）

```
$ git show --stat 152e3affc -- plugin/scripts/process-budget.sh
 plugin/scripts/process-budget.sh | 462 ++++++++++++++++++++++++++++++---------
 1 file changed, 363 insertions(+), 99 deletions(-)
$ git show --stat fc31ee5d7 -- plugin/scripts/verify-deliver-coldstart.sh
 plugin/scripts/verify-deliver-coldstart.sh | 7 ++++++-
 1 file changed, 6 insertions(+), 1 deletion(-)
```

用 `sh-census-check.ts` 导出的 `countCodeLines` 逐提交读数（`git show <rev>:<file>`）：

```
process-budget.sh @152e3affc^ = 207
process-budget.sh @152e3affc  = 352
process-budget.sh @HEAD        = 352
process-budget.sh @develop     = 352
verify-deliver-coldstart.sh @fc31ee5d7^ = 6283
verify-deliver-coldstart.sh @fc31ee5d7  = 6284
verify-deliver-coldstart.sh @HEAD        = 6284
```

恒等式：`7490 + 145 + 1 = 7636`。

### AC3 — 上一轮没守住的机制读数

```
$ git show 0f839f56a:plugin/test/sh-census-check.test.mjs | grep -c '7500'
0
$ grep -c '7500' plugin/test/sh-census-check.test.mjs
0
$ grep -n 'exceptionLines' plugin/test/sh-census-check.test.mjs    # 改前
333:test("AC5: exception-listed files still APPEAR in files[] (exception:true) and are summed into exceptionLines", ...
339:  assert.ok(reading.totals.exceptionLines > 0, ...
341:  // The excluded file's lines must be in exceptionLines and OUT of the ratchet axis.
344:    reading.totals.exceptionLines,
```

⇒ 三处既存断言只有「标题 / >0 / 恒等式」，`7500` 这个上限**不在** suite 的断言集内。

### AC4 — 修复后判据（criterion 逐字 exit 0）

```
$ cd /home/yale/work/quay-worktrees/gap-ac315-exception-ceiling-unguarded-against-exception-file-growth
$ bash .quay/ac315-before-criterion.sh
=== RUN 1 ===
EXIT=0
=== RUN 2 ===
EXIT=0
```

census 修复后逐字：`evaluated: true` / `verdict.ok: true` / `over: []` / `raised: []` / **`totals.exceptionLines: 7425`**（≤7500，且 ≤7490 目标）/ `embeddedInterpreterLines: 6578` / `duplicateCopies: 0`。7 文件表：

```
plugin/scripts/process-budget.sh 352
plugin/scripts/send-keys-reliable.sh 194
plugin/scripts/supervisor-bus.sh 146
plugin/scripts/supervisor-deliver.sh 192
plugin/scripts/supervisor-observe.sh 297
plugin/scripts/supervisor-preempt.sh 171
plugin/scripts/verify-deliver-coldstart.sh 6073
SUM: 7425
```

### AC5 — 新守卫能取假

`node --test plugin/test/sh-census-check.test.mjs`：

```
✔ AC-315: exceptionLines is under the FIXED 7500 ceiling on the real repo — and the ceiling can bite (0.43891ms)
ℹ tests 23
ℹ pass 23
ℹ fail 0
```

负控逐字（把 `EXCEPTION_LINES_CEILING` 从 7500 改成 7000 的临时副本上跑同一文件，跑完即删——这是真读数，不是复刻逻辑）：

```
✖ AC-315: exceptionLines is under the FIXED 7500 ceiling on the real repo — and the ceiling can bite (0.243554ms)
  Error: exceptionLines=7425 > 7000 — 例外清单被合法增长顶破固定上限（goals/AC-315 的 criterion 第三段）
      at assertExceptionCeiling (…/plugin/test/ac315-negctl-tmp.test.mjs:394:33)
ℹ pass 22
ℹ fail 1
```

（守卫本体还含两条同族负控：喂 `{exceptionLines: 7501}` 必抛 `/exceptionLines=7501 > 7500/`；喂 `{}` 抛 `NOT-EVALUATED`——「未评估」与「合格」不同形，硬规则 3b。）

### AC6 — 减行未弄坏行为

```
$ bash plugin/scripts/verify-deliver-coldstart.sh --selfcheck
EXIT=0
selfcheck: ac-record-schema(AC1 drop-a-criterion-field) rc=1 drift-line=1 names-field=1 (expect non-0/1/1 …)
selfcheck: ac-record-schema(AC1 whole-row-removed) rc=1 unregistered=1 (expect non-0/1 …)
selfcheck: PASS — …
```

`node --test plugin/test/verify-deliver-coldstart.test.mjs`：

```
ℹ tests 31
ℹ pass 31
ℹ fail 0
```

`process-budget.sh` **未被改动**（`git show --stat ac61b14f4` 不含它），故 `process-budget-liveness.test.mjs` 不属本条必跑面。

### AC7 — 未走禁止路径

```
$ git show --stat ac61b14f4
 plugin/scripts/ac-record-schema-report.py  | 256 ++++++++++++++++++++++++++++
 plugin/scripts/verify-deliver-coldstart.sh | 263 +----------------------------
 plugin/test/sh-census-check.test.mjs       |  60 +++++++
 3 files changed, 321 insertions(+), 258 deletions(-)

$ git show --stat --name-only ac61b14f4 | grep -E 'goals/AC-315|sh-census-exceptions\.txt|sh-census-baseline\.json'
(none — 0 hits)
```

## ADR-007 暗轴记录

该轴仍暗,理由:本改动只搬 shell 内的内嵌解释器程序并新增一条 census 断言，未触及任何 TS 包源码，L_D/L_G 的 archguard 读数在本轮无可比对象（不是读作 0，是本改动不进入该图）。

## Touches

- plugin/scripts/verify-deliver-coldstart.sh
- plugin/scripts/ac-record-schema-report.py
- plugin/scripts/capability-catalog-declarations.json
- plugin/scripts/process-budget.sh
- plugin/test/sh-census-check.test.mjs
- plugin/test/verify-deliver-coldstart.test.mjs
- plugin/test/process-budget-liveness.test.mjs
- tasks/gap-ac315-exception-ceiling-unguarded-against-exception-file-growth.md

## Blocker

**2026-12-04T15:50:26.116Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: incomplete suite (16/651 files) — recovery exhausted at floor concurrency 16 — no declared rung produced a complete verdict (16); needs a code/config fix, see plugin/scripts/full-suite-runner.ts
- run_id：wk-prod-anchor
