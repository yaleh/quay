---
id: gap-pec008-resolver-failure-reads-as-pass
title: AC-1092 判据在解析器故障时仍报 pass：resolveNodes() 的 not-evaluated 是非 blocking ⇒ git
  ls-files 失败时 25 条臂「没看」而 verdict=pass（硬规则 3b）
status: todo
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

- [ ] AC1｜**仪器故障必须是 blocking，且不得伪装成模块违规**：在 `gitLsFiles` 抛错的注入面上跑 `--check`，判据**不返回 0**（exit 3，或 `summary:` 的 `blocking` ≥1 且 `verdict` 非 `pass`）；贴注入命令原文、`summary:` 行、exit code。⛔ 不许把该臂改成 `fail`——那会把仪器故障误报成「模块没 import」（`1374fe9e5` 修的正是反方向）。
- [ ] AC2｜**负控：干净仓库读数不变**：未注入时仍 `arms=25 pass=25 fail=0 not-evaluated=0`、`verdict: pass`、exit 0；贴 summary 与 exit。
- [ ] AC3｜**有测试钉住，而不是只有代码**：在 `plugin/test/pec-checker-specifier-resolution.test.mjs` 新增一条臂（或新测试文件），驱动 `resolveNodes()` 的故障路径并断言其 blocking；贴 `node --test` 的 pass 计数与该臂 TAP 原文。⛔ 只改实现不补测试视为未完成——本条缺陷存在的原因正是「判据没有测试在失败路径上执行它」。

## DoD

- 干净仓库：`node scripts/analysis/pec-008-009-projection-scale.mjs --check` exit 0 且 `not-evaluated=0`；注入面：exit 3（或 blocking ≥1）。两读逐字进 Evidence。
- 判据不得被放宽：25 条臂名逐字不变（`diff` 为空），`grep -c 'problems\.push('` 不下降。
- 新负控可证伪：先贴未修时的红、再贴修后的绿（同一测试文件）。

## Touches

- scripts/analysis/pec-008-009-projection-scale.mjs
- plugin/test/pec-checker-specifier-resolution.test.mjs
- tasks/gap-pec008-resolver-failure-reads-as-pass.md
