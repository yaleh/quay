---
id: gap-ac1092-criterion-reverify-after-pec-checker-repair
title: AC-1092 判据复验与留痕：两条红臂的修复由在飞任务
  gap-pec-checkers-pin-pre-move-import-specifiers 承担（⛔ 本任务不重复修判据）
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-pec-checkers-pin-pre-move-import-specifiers
goal_ac: AC-1092
---
## Proposal

**结论：本任务不重复修复判据。** AC-1092 的两条红臂与 AC-1091 的红臂是**同一提交、同一病根的成簇缺陷**，修复已由在飞任务 `gap-pec-checkers-pin-pre-move-import-specifiers`（status: ready —— 本任务立案时是 todo，本文落笔时已 ready）承担——它的 `## Touches` 逐字包含本 AC 的判据文件 `scripts/analysis/pec-008-009-projection-scale.mjs`，其 AC 第 3 条逐字要求 `pec-008:no-redeclaration` 与 `pec-008:serve-reader` 两条臂转 `[pass]`，其 AC 还用 `:842`、`:1978`、`:1045` 三处点名了同一批断言位。再立一份修同一文件的判据任务，只会让两个任务在同两份文件上按 Touches 串行，白付一次固定成本、无并行收益。

**本任务唯一的 deliverable：AC-1092 自己的证据闭环。** 在 peer 落地后，用**本 AC 的 criterion 原命令**独立复跑，核验三件事并逐字留痕：① 两条曾红臂真的转 `[pass]`；② 其余 23 臂没有因此变红；③ 判据的绿不是靠删断言或把 FAIL 改成 NOT-EVALUATED 换来的。

### 本轮逐字实跑读数（2026-12-28，本机主检出，不是台账尾巴）

```
$ node scripts/analysis/pec-008-009-projection-scale.mjs --check ; echo EXIT=$?
    [fail] pec-008:no-redeclaration — the projection does not import ./graph-contract.ts — it would be re-deriving that layer (417ms)
    [fail] pec-008:serve-reader — report-ui does not read the projection API (63ms)
summary: arms=25 pass=23 fail=2 not-evaluated=0 (blocking=0)
verdict: fail (exit 1)
EXIT=1
```

两条臂各自**只有一个** problem 被列出（`fail(problems.join("; "))` 会列出全部），这本身是读数：两条臂的其余断言（既有导出完好、既有 12 条路由仍被派发、`/reports/api/projection` 真的从 `projectView` 作答、HTML 标记齐全、拒绝查询返回 400 + `PROJECTION_VIEW_UNKNOWN`）**在本轮已全部通过**，红只落在两处路径字面量上。

### 为什么上一轮「修复」没顶住（criterion 曾是绿的）

`PEC-008` / `PEC-009`（均 `done`，`goal_ac: AC-1092`）把这两条臂做绿过。翻红不是实现退化，而是**判据断言的是一个路径拼写，不是它声称的性质**。重构 `4fafa8377`（2026-12-28T22:08，`refactor(semantic): extract semantic/graph/`）把语义图模块整体下移一层，同步改了模块内的 import 与判据里的顶层路径常量（`PROJECTION_REL`、`SEMANTIC_RELS` 都已跟上），**但漏掉两处断言位上的字面量**：

- `scripts/analysis/pec-008-009-projection-scale.mjs:490` 要求子串 `"./graph-contract.ts"`；搬后真实 import 是 `./contract/graph-contract.ts`（契约模块被下移到 `graph/contract/`）⇒ 子串不再命中。
- `scripts/analysis/pec-008-009-projection-scale.mjs:1045` 的正则要求 `from "../semantic/graph-projection.ts"`；真实 import 是 `../semantic/graph/graph-projection.ts`（`report-ui.ts:34`）⇒ 正则不再命中。

两个被断言的性质**至今为真**：`packages/quay/src/semantic/graph/graph-projection.ts:60` 确实 `import * as G from "./contract/graph-contract.ts"`，`packages/quay/src/serve/report-ui.ts:34` 确实 `import * as GraphProjection from "../semantic/graph/graph-projection.ts"`。所以这是**仪器故障**，不是被测对象故障：判据把「模块身份」测成了「路径拼写」，于是任何搬家都会误报（硬规则 4c：判据点名的量必须穿过所有中间层还取得到；这里的中间层就是一串路径字符）。

### 为什么修法在 peer 那里而不在这里

peer 的修法方向（原文）是「解析后比对目标路径」——把字面量换成解析后的绝对路径比对，并给「目标不存在」一个独立取值（`target-missing`），使下次搬家只需改一个常量、改错时以 `target-missing` 红出而不是误报成「模块违规」。这正是本 AC 需要的修法（它同时保住了两条臂的牙：缺 import 仍红、重声明仍红）。本任务不重写它，只在其落地后取证。

<!-- dedup-ref -->
去重/粒度决定：mechanism 查重命中 `gap-pec-checkers-pin-pre-move-import-specifiers`（立案时 todo，落笔时已 ready，仍在飞）。按「同一机制不并立」，本任务不承担修复，只承担该修复在 AC-1092 判据上的独立复验与留痕；`task-granularity-advice --touches` 对本任务 Touches 返回 `peers: []`（无文件重叠：复验只读判据、只写证据文件）。

## AC

- [ ] `node scripts/analysis/pec-008-009-projection-scale.mjs --check` 在本机主检出 exit 0，`summary:` 行为 `arms=25 pass=25 fail=0 not-evaluated=0`、`verdict: pass`；把该 summary 行原文、`pec-008:no-redeclaration` 与 `pec-008:serve-reader` 两条 `[pass]` 行原文逐字贴进 Evidence 区，并把整份输出存到 `.quay/ac1092-verify/criterion.txt`
- [ ] 这两条臂的绿不是靠放宽判据：贴 `grep -o 'notEvaluated(' scripts/analysis/pec-008-009-projection-scale.mjs | wc -l` = 1（与本轮立案读数相同）与 `grep -o 'problems\.push(' scripts/analysis/pec-008-009-projection-scale.mjs | wc -l` = 276（与本轮立案读数相同），并贴 `git show --stat` peer 的落地提交，确认改动只落在两处断言实现、没有删除任何 `problems.push(`、没有把 `[Aa]rm("` 注册行改成 `notEvaluated`
- [ ] 负控仍在：`node --test plugin/test/pec-checker-import-specifiers.test.mjs` 全 pass，贴 pass 计数与其中「注入一条违规 import ⇒ 对应臂报红」的断言片段原文（证明断言能取假，不是恒真）
- [ ] 若 peer 已 done 但本 AC 任一臂仍红：本任务保持未完成并转 `needs-human`，body 写明哪条臂仍红、peer 的哪条 AC 并未成立；⛔ 不以 peer 的 `done` 状态代替本 AC 的读数

## DoD

- 读数逐字落进本任务 Evidence 区：命令原文、exit code、`summary:` 行、两条臂原文、两个 `grep -o` 计数——「peer 已 done / 应当会绿」不算证据（DIR-026 Reading A：产物在，不等于被操作过）。
- 本任务不改任何判据与生产代码：贴 `git diff --stat`，改动面只有 `tasks/gap-ac1092-criterion-reverify-after-pec-checker-repair.md` 与 `.quay/ac1092-verify/` 证据；`git diff --stat -- scripts packages plugin` 为空。
- 本 AC 的 criterion 文本在本任务前后逐字相同：贴 `goal_get AC-1092` 的 `criterion` 前后两读，证明本任务是取证而不是改判据（⛔ 不改宽、不改路径无关、不降门槛）。

## Touches

- tasks/gap-ac1092-criterion-reverify-after-pec-checker-repair.md
- .quay/ac1092-verify/criterion.txt
