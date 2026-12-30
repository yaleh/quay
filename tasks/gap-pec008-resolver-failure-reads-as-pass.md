---
id: gap-pec008-resolver-failure-reads-as-pass
title: AC-1092 判据在解析器故障时仍报 pass：resolveNodes() 的 not-evaluated 是非 blocking ⇒ git
  ls-files 失败时 25 条臂「没看」而 verdict=pass（硬规则 3b）
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
depends_on: []
---
**type:** finding

## Finding

**结论｜`scripts/analysis/pec-008-009-projection-scale.mjs`（AC-1092 的唯一判据）在**无法枚举仓库模块**时报**非 blocking** 的 `not-evaluated`，而 exit code 只由 blocking 的 not-evaluated 触发（`summarize()`，`:1904-1918`）⇒ **仪器故障与「查过且合格」同形**：`git ls-files` 失败时每一处相对 import 都解析不到，臂「没看」，`--check` 仍 `verdict: pass (exit 0)`。AC-1092 的 criterion 只有这一条命令，没有第二个东西替它区分这两件事。

上游契约本身就写着这不许发生：`plugin/scripts/import-graph-check.ts:347-354` 的 `gitLsFiles` 注释逐字：「Throws on failure (a caller turns that into evaluated:false — a checker that cannot enumerate its input is never conflated with "the graph is empty")」。调用方把 `evaluated:false` 变成了**不改变 verdict 的取值** ⇒ 契约在消费端被违约。

**为什么这不是 PEC-004 记下的那条「可接受的非阻塞 not-evaluated」**（`tasks/PEC-004.md:74`：`not-evaluated=1 (blocking=0)`、`verdict: pass`）：那条是**声明式缺席**——一个已知未注册的段，理由具名、由设计决定；本条的触发面是**仪器故障**（枚举失败），它不改变任何臂的判定输入，却让 verdict 保持 pass。两者共用同一输出形态，正是本条要分开的东西（硬规则 3b）。

**读数（2026-12-30，主检出，逐字）**：

```
$ sed -n '456p' scripts/analysis/pec-008-009-projection-scale.mjs
const notEvaluated = (detail, blocking = false) => ({ state: STATE.NOT_EVALUATED, detail, blocking });
$ sed -n '519,526p' scripts/analysis/pec-008-009-projection-scale.mjs
function resolveNodes() {
  try {
    return { nodes: new Set(gitLsFiles(REPO_ROOT)) };
  } catch (err) {
    return { unevaluated: notEvaluated(`cannot enumerate repo modules (${err && err.message}) — the import targets could not be resolved, so this arm did not look`) };
  }
}
$ sed -n '1904,1918p' scripts/analysis/pec-008-009-projection-scale.mjs
  const notEvaluated = arms.filter((entry) => entry.state === STATE.NOT_EVALUATED);
  const blockingNotEvaluated = notEvaluated.filter((entry) => entry.blocking !== false);
  ...
  } else if (blockingNotEvaluated.length > 0) {
    exitCode = 3;
    verdict = "not-evaluated";
  }
```

触发面是真的：`gitLsFiles` 走 `execFileSync("git", ["-C", root, "ls-files", …])`，在非 git 目录、`git` 不在 PATH、或检出被搬走/打包成不含 `.git` 的产物时都会抛。今天它不炸，只是因为本仓恰好是干净 git 工作树。

**来源**：`gap-ac1092-criterion-reverify-after-pec-checker-repair` 的 2026-12-30 复验轮顺带读数（该任务只做复验、按它的 DoD 不改判据，故缺陷另立载体）。

## AC

- [x] AC1｜**仪器故障必须是 blocking，且不得伪装成模块违规**：在 `gitLsFiles` 抛错的注入面上跑 `--check`，判据**不返回 0**（exit 3，或 `summary:` 的 `blocking` ≥1 且 `verdict` 非 `pass`）；贴注入命令原文、`summary:` 行、exit code。⛔ 不许把该臂改成 `fail`——那会把仪器故障误报成「模块没 import」（`1374fe9e5` 修的正是反方向）。
- [x] AC2｜**负控：干净仓库读数不变**：未注入时仍 `arms=25 pass=25 fail=0 not-evaluated=0`、`verdict: pass`、exit 0；贴 summary 与 exit。
- [x] AC3｜**有测试钉住，而不是只有代码**：在 `plugin/test/pec-checker-specifier-resolution.test.mjs` 新增一条臂（或新测试文件），驱动 `resolveNodes()` 的故障路径并断言其 blocking；贴 `node --test` 的 pass 计数与该臂 TAP 原文。⛔ 只改实现不补测试视为未完成——本条缺陷存在的原因正是「判据没有测试在失败路径上执行它」。

## DoD

- 干净仓库：`node scripts/analysis/pec-008-009-projection-scale.mjs --check` exit 0 且 `not-evaluated=0`；注入面：exit 3（或 blocking ≥1）。两读逐字进 Evidence。
- 判据不得被放宽：25 条臂名逐字不变（`diff` 为空），`grep -c 'problems.push('` 不下降。
- 新负控可证伪：先贴未修时的红、再贴修后的绿（同一测试文件）。

## Touches

- tasks/gap-pec008-resolver-failure-reads-as-pass.md
- scripts/analysis/pec-008-009-projection-scale.mjs
- plugin/test/pec-checker-specifier-resolution.test.mjs

## Evidence

实现：`notEvaluated()` 默认值 `blocking = false` → `true`（fail-closed：声明式缺席必须显式写 `blocking: false`，`run()` 里未注册段的 `segment` 闸本来就是显式的）；`resolveNodes()` 导出并把枚举器做成可注入的 `lsFiles`（默认 `gitLsFiles`），状态仍是 `not-evaluated` 而非 `fail`（`1374fe9e5` 修的是反方向：不得把枚举失败印成「模块没 import」）。

**AC1｜仪器故障 blocking（注入面 = `PATH` 里没有 git，`gitLsFiles` 的 `execFileSync` 抛 `spawnSync git ENOENT`）**

```
$ env -i PATH=/nonexistent HOME=/tmp /home/yale/.nvm/versions/node/v24.21.0/bin/node \
    scripts/analysis/pec-008-009-projection-scale.mjs --check
    [not-evaluated] pec-008:no-redeclaration — cannot enumerate repo modules (spawnSync git ENOENT) — the import targets could not be resolved, so this arm did not look (671ms)
    [not-evaluated] pec-008:serve-reader — cannot enumerate repo modules (spawnSync git ENOENT) — the import targets could not be resolved, so this arm did not look (79ms)
summary: arms=25 pass=23 fail=0 not-evaluated=2 (blocking=2)
verdict: not-evaluated (exit 3)
exit=3
```

修复前同一条命令（同一注入面，逐字）：

```
summary: arms=25 pass=23 fail=0 not-evaluated=2 (blocking=0)
verdict: pass (exit 0)
exit=0
```

输出里没有任何 `[fail]` 行：仪器故障仍报 `not-evaluated`，没有伪装成模块违规。

**AC2｜负控：干净仓库读数不变**

```
$ node scripts/analysis/pec-008-009-projection-scale.mjs --check
summary: arms=25 pass=25 fail=0 not-evaluated=0 (blocking=0)
verdict: pass (exit 0)
exit=0
```

**AC3｜测试钉住失败路径（`plugin/test/pec-checker-specifier-resolution.test.mjs` §8）**

```
$ node --test --test-reporter=tap plugin/test/pec-checker-specifier-resolution.test.mjs
ok 15 - --check on an injection surface where git cannot be spawned exits 3 (blocking), and is not read as a module violation
ok 16 - resolveNodes(): a throwing enumerator yields a BLOCKING not-evaluated and never a (silently empty) node set
ok 17 - resolveNodes(): the production path (no seam) still enumerates the real checkout
# tests 17
# pass 17
# fail 0
```

未修时的红（同一条命令，只加了 ok 15 那条臂、实现未改）：`# tests 15` / `# pass 14` / `# fail 1`，失败断言 `actual: 0, expected: 3`——判据在 git 不可用时仍报 exit 0。ok 15 走的是**生产载体**（真 `--check` 子进程 + 真枚举失败），不是 fixture；ok 16/17 直接驱动 `resolveNodes()` 本身（故障臂 + 生产默认路径），不是测试里的副本。

**DoD**

- 干净仓库 `exit 0`、`not-evaluated=0`；注入面 `exit 3`、`blocking=2`。两读逐字见上。
- 判据未放宽：修复前后 `--check` 输出的臂名集合各 25 条，`sort | diff` 为空（`ARM NAMES DIFF: EMPTY`）；`grep -c 'problems.push('` **277 → 277**（未下降）。
- 新负控可证伪：先红（`# fail 1`，`0 !== 3`）后绿（`# fail 0`），同一测试文件。
- 硬规则 5b 旁扫：全仓 `blocking = false` 默认助手只有这一处（已修，`grep -rn "blocking = false" scripts/ plugin/scripts/` 现无命中）；姊妹判据 `scripts/analysis/pec-006-007-residual-decision.mjs` 在同一注入面下修复前已是 `summary: arms=18 pass=17 fail=0 not-evaluated=1 (blocking=1)` / `verdict: not-evaluated (exit 3)`，无同类缺陷。

## ADR-007 暗轴

- 该轴仍暗,理由:本改动只把一个分析判据的 not-evaluated 从非 blocking 改成 blocking，外加一条测试臂；diff 不新增任何 import 语句、模块或依赖边（`gitLsFiles` 原本就已 import），因此 L_D/L_G 的结构读数与本改动无关，本轮未重跑 archguard 结构分析。
