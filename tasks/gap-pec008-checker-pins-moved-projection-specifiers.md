---
id: gap-pec008-checker-pins-moved-projection-specifiers
title: AC-1096 的唯一缺口＝AC-1092 的两条假红臂：pec-008-009 检查器仍钉 4fafa8377 搬家前的
  `./graph-contract.ts` 与 `../semantic/graph-projection.ts` 字面量 ——
  改为「解析后比对目标」，`target-missing` 独立取值，并让该检查器被测试真正执行
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1096
---
## Proposal

**结论：AC-1096 的缺口只有一条，就是 AC-1092 判据的两条假红臂。** 本任务修这两条臂的**测量方式**（一个语义断言都不放松），修完后 AC-1096 自己的判据在真实工作树上 exit 0 —— 这是本任务唯一要交付的量，也是它挂 `goal_ac: AC-1096` 而不是 AC-1092 的理由（见「归属」段）。

### 一、本轮当场取的读数（不是台账尾巴）

（1）**AC-1096 的判据本身**（原文取自 `goal show AC-1096 --json` 的 `criterion` 字段，`sh -c` 实跑，cwd = 本仓主检出）：

```
UNMET: 1 of 6 achieved GOAL-931 AC(s) are refuted by their own criterion right now: AC-1092:1
EXIT=1        (wall=18.66s)
```

⇒ 在域 achieved 共 6 条（AC-1088/1089/1090/1091/1092/1093），`notEvaluated` 为 0，**当前被自己判据推翻的只有 AC-1092 一条**。`expect` 里写的 AC-1090 / AC-1091 本轮已复绿（上一轮由 `gap-pec-checkers-pin-pre-move-import-specifiers` 修好），所以本任务只需处理 AC-1092。
读数也是「不是超时/未评估」的证据：18.66s 远低于该记录没有 `timeoutMs` 时的 60s 默认门限（本机读数）。

（2）**AC-1092 的判据**：

```
$ node scripts/analysis/pec-008-009-projection-scale.mjs --check ; echo EXIT=$?
    [fail] pec-008:no-redeclaration — the projection does not import ./graph-contract.ts — it would be re-deriving that layer (386ms)
    [fail] pec-008:serve-reader — report-ui does not read the projection API (53ms)
summary: arms=25 pass=23 fail=2 not-evaluated=0 (blocking=0)
verdict: fail (exit 1)
EXIT=1
```

（3）**5 条邻居 achieved AC 的判据同轮全部 exit 0**：AC-1088 / AC-1089 / AC-1090 / AC-1091 / AC-1093（逐条实跑）。⇒ 把这两条臂修绿，AC-1096 即 6/6，不需要动任何别的 AC。

### 二、两条红臂都是假红：判据钉着搬家前的字面量，被断言的对象已经搬走

commit `4fafa8377`（`refactor(semantic): extract semantic/graph/ …`，2026-12-28 22:08 +0800）把语义包拆层，**更新了真实的 import 语句，没更新判据臂里【断言用的】specifier 字面量**。于是「判据指的那个字符串」与「代码的实际布局」不再是同一件事，而判据照样给出一个与「模块违规」同形的红（硬规则 4c：判据点名的量没穿过中间层；4b：该量已不再反映实际）。

真实值（本轮实读）：

```
packages/quay/src/semantic/graph/graph-projection.ts:60  import * as G from "./contract/graph-contract.ts";
packages/quay/src/serve/report-ui.ts:34                   import * as GraphProjection from "../semantic/graph/graph-projection.ts";
```

| # | 文件:行 | 断言里的过期字面量 | 当前真值 | 红臂 |
|---|---|---|---|---|
| A | `pec-008-009-projection-scale.mjs:490` | required 列表里的 `"./graph-contract.ts"`（同表其余 5 项仍是同级目录，未过期） | `"./contract/graph-contract.ts"` | `pec-008:no-redeclaration` |
| B | `pec-008-009-projection-scale.mjs:1045` | `/from\s+"\.\.\/semantic\/graph-projection\.ts"/` | `report-ui.ts:34` = `from "../semantic/graph/graph-projection.ts"` | `pec-008:serve-reader` |

两条臂的**语义**（「投影层 import 共享契约」/「report-ui 读投影 API」）今天都仍然成立 —— 红的是判据自己。

### 三、为什么这轮才轮到它（归属与不重复）

同病根的成簇清单由上一轮任务 `gap-pec-checkers-pin-pre-move-import-specifiers`（`done`，`goal_ac: AC-1091`）全量列出，它**只修了第 1 行**（`pec-006-007-residual-decision.mjs`），并在「范围」段把上表 A/B 两行逐字标为「AC-1092 载体（**尚未立案**），按驱动规则应由下一轮为它立案。本任务不代劳」。⇒ 本任务就是那一轮。

<!-- dedup-ref -->
同 AC / 同机制的关联记录（均为**非重复**的明示）：`gap-pec-checkers-pin-pre-move-import-specifiers`（`done`，已修 `pec-006-007` 那份，A/B 两行明确留给后续立案）；`gap-ac1092-criterion-reverify-after-pec-checker-repair`（`needs-human`，任务体逐字「⛔ 本任务不重复修判据」，只做 peer 落地后的复验，且它的 `## Touches` 不含本判据文件）；`PEC-008` / `PEC-009` / `gap-theme-projection-quadratic-themescope-relations-scan`（均 `done`，是这两条臂的原始交付，`done` ≠ 现在为真）。granularity 工具实测（`task-granularity-advice.ts --touches scripts/analysis/pec-008-009-projection-scale.mjs --touches plugin/test/pec-checker-specifier-resolution.test.mjs --json`）：`peers: []`、`mentions: []` ⇒ **没有任何 open 任务声明本文件，无需合并（separate：独立验收面、不同 AC、并进一个「只复验」形态的任务会改掉它自己的 shape）**。

### 四、为什么现有测试没拦住

`plugin/test/pec-*.test.mjs` 只 import 判据文件里的 fixture 与函数，**从不执行 `--check` 臂套件**。所以臂可以烂掉而测试全绿 —— 上一轮已为此新增 `plugin/test/pec-checker-specifier-resolution.test.mjs`（执行 `pec-006-007` 那份），但 `pec-008-009` 这份仍无人执行。本任务复用同一个测试文件把第二份也纳入执行面（不新建并行机制）。

## Plan

1. **臂 A（`:490`）改成解析后比对**：复用 `plugin/scripts/import-graph-check.ts` 已有的仪器（`extractImports` / `resolveSpecifier` / `gitLsFiles`），把「required 列表里逐个 `line.includes(spec)`」换成「该模块的 import 边里存在一条，其**解析后的仓库相对路径**等于目标模块路径」。目标路径写成**单个常量**（`PROJECTION_CONTRACT_REL` 及同表的五个兄弟模块路径），下次搬家只改常量一处。
2. **目标不存在必须是独立取值（硬规则 3b）**：常量指向的模块解析不到时，臂的 detail 必须是 `target-missing: …`（带上期望路径），**不得**与「该层没有 import 契约」共用一条消息 —— 那正是这次事故的形状（把「判据自己坏了」伪装成「模块违规」）。
3. **臂 B（`:1045`）同样改成解析后比对**：读 `report-ui.ts` 的 import 边，断言其中存在一条解析后等于投影模块路径；投影目标解析不到 ⇒ `target-missing`（与「report-ui 不读投影 API」区分）。⛔ 不要用 `includes` / `endsWith` 之类的弱匹配代替解析（那会把臂改成近似恒真）。
4. **保留负臂**：注入违规 import / 摘掉投影 import 必须让对应臂变红；只做正臂等于把判据改成恒真（硬规则 4 推论四）。
5. **让这份检查器被真正执行**：扩展 `plugin/test/pec-checker-specifier-resolution.test.mjs` —— 以子进程跑 `node scripts/analysis/pec-008-009-projection-scale.mjs --check`，断言 exit 0、输出无 `[fail]`、且 A/B 两条臂各有一行 `[pass]`；再补负向断言（pre-move 拼写解析不到目标 ⇒ 该臂红且 detail 不含 `target-missing`；目标缺失 ⇒ detail 含 `target-missing` 与期望路径）。⛔ 不得把已绿的 `pec-006-007` 部分改弱。
6. **不迁移红**：改完后逐条重跑 6 条 achieved AC 的判据（AC-1088/1089/1090/1091/1092/1093），确认 5 条邻居读数不变；再跑 AC-1096 自己的判据确认 6/6。

## AC

> 全部读数取自本任务 worktree `/data/home/yale/work/quay-worktrees/gap-pec008-checker-pins-moved-projection-specifiers`，
> HEAD `1db683715`（含 develop `8746df124` 的 merge），代码提交 `1374fe9e5`。

- [x] AC-1096 自己的判据（原文取自 `goal show AC-1096 --json` 的 `criterion`，`sh -c` 在真实工作树上跑）exit 0 且 stdout 打印 `{"judged":6,"notEvaluated":0}`；贴命令原文、stdout 原文、exit code 与 wall time。⚠️ 这一条是承重臂：它的作用域是**整个 achieved GOAL-931 集合**，不是 AC-1092 一条。
      **读数**（criterion 1314 字节，逐字取自 `goal show AC-1096 --json --root <WT>`；cwd = 本 worktree）：
      ```
      $ sh -c "$(cat /tmp/ac1096-criterion.sh)"      # = node -e '…遍历 goals/AC-*.md 里 goal:GOAL-931 & status:achieved…'
      {"judged":6,"notEvaluated":0}
      EXIT=0        (wall=11.70s)
      ```
      修前同一条判据是 `UNMET: 1 of 6 … AC-1092:1 / EXIT=1`；现在是 6 条全绿、`notEvaluated` 0 ⇒ 本任务是那**唯一一条**缺口。
      缺口那条（AC-1092，criterion = `node scripts/analysis/pec-008-009-projection-scale.mjs --check`）现在单独跑也绿：
      ```
      $ sh -c "$(cat /tmp/AC-1092.sh)"
      summary: arms=25 pass=25 fail=0 not-evaluated=0 (blocking=0)
      verdict: pass (exit 0)
      EXIT=0        (wall=1.84s)
      ```

- [x] `node scripts/analysis/pec-008-009-projection-scale.mjs --check` exit 0，`summary:` 行 `fail=0`、`verdict: pass`；逐字贴 `pec-008:no-redeclaration` 与 `pec-008:serve-reader` 两条 `[pass]` 行原文（含它们报出的解析后目标路径）。
      ```
      $ node scripts/analysis/pec-008-009-projection-scale.mjs --check ; echo EXIT=$?
          [pass] pec-008:no-redeclaration — redefinitions=0 (none in the projection); imports 6 modules on the RESOLVED target (packages/quay/src/semantic/graph/contract/graph-contract.ts via ./contract/graph-contract.ts@L60, packages/quay/src/semantic/graph/graph-store.ts via ./graph-store.ts@L61, packages/quay/src/semantic/graph/theme-identity.ts via ./theme-identity.ts@L63, packages/quay/src/semantic/graph/history-query.ts via ./history-query.ts@L62, packages/quay/src/semantic/graph/claim-residual.ts via ./claim-residual.ts@L64, packages/quay/src/semantic/graph/status-assessment.ts via ./status-assessment.ts@L65; contract target packages/quay/src/semantic/graph/contract/graph-contract.ts); none of them imports it; no external graph database (413ms)
          [pass] pec-008:serve-reader — report-ui exports intact (13); parseDisplayWindow still report.frozenAt; 13 existing routes still dispatched; packages/quay/src/serve/report-ui.ts → packages/quay/src/semantic/graph/graph-projection.ts via ../semantic/graph/graph-projection.ts@L34 (value) — matched on the resolved target, not the spelling; /reports/api/projection answered 13 relation row(s) from projectView; HTML page markers present; refused ⇒ 400 + code (63ms)
      summary: arms=25 pass=25 fail=0 not-evaluated=0 (blocking=0)
      verdict: pass (exit 0)
      EXIT=0
      ```
      两条 `[pass]` 行都直接打印**解析后的仓库相对目标**（`packages/quay/src/semantic/graph/contract/graph-contract.ts` / `packages/quay/src/serve/report-ui.ts → packages/quay/src/semantic/graph/graph-projection.ts`）—— 用 `line.includes(...)` 的臂打印不出这个量。

- [x] 断言位已无过期字面量：贴 `grep -n '\./graph-contract\.ts"' …` 与 `grep -n 'semantic/graph-projection\.ts' …` 的命中数与前 3 条原文，并说明哪一条是「新路径常量」（允许存在）哪一条是旧的断言字面量（必须为 0）；贴改写后的行原文（解析比对调用处 + 常量定义处）。
      ```
      $ grep -n '\./graph-contract\.ts"' scripts/analysis/pec-008-009-projection-scale.mjs
      (无输出)                      count=0     ← 旧的断言字面量：0 ✅
      $ grep -n 'semantic/graph-projection\.ts' scripts/analysis/pec-008-009-projection-scale.mjs
      535: *  `from "../semantic/graph-projection.ts"` and went red when the module moved into `graph/`. */
      1189:  // `../semantic/graph-projection.ts` and reported "report-ui does not read the projection API" after
      count=2   ← 两条都在【注释】里，记录被删掉的那条旧断言（硬规则 2 按位置判定：注释不是断言）；
                  可执行的断言出现 0 次
      $ grep -n 'graph-contract\.ts' scripts/analysis/pec-008-009-projection-scale.mjs
      86:import * as G from "../../packages/quay/src/semantic/graph/contract/graph-contract.ts";   ← checker 自己 import 真模块
      120: * pre-move specifier `./graph-contract.ts` — …                                                   ← 注释：缺陷说明
      124:export const PROJECTION_CONTRACT_REL = "packages/quay/src/semantic/graph/contract/graph-contract.ts";  ← 【新路径常量】
      ```
      **判定**：`124` 是允许存在的「新路径常量」（唯一一处 layout 耦合点）；`120`/`535`/`1189` 是注释（不是断言位）；旧的**可执行**断言字面量 = 0。
      改写后的行原文：
      ```
      106: export const PROJECTION_REL = "packages/quay/src/semantic/graph/graph-projection.ts";
      124: export const PROJECTION_CONTRACT_REL = "packages/quay/src/semantic/graph/contract/graph-contract.ts";
      127: export const PROJECTION_REQUIRED_TARGETS = [PROJECTION_CONTRACT_REL, ...SEMANTIC_RELS];
      472: export function resolvedRelativeEdges({ source, fromRel, nodes }) {
      636:   const judged = judgeProjectionImports({ source, nodes: resolved.nodes });          ← 臂 A 调用处
      642:   const importsProjection = resolvedRelativeEdges({ source: text, fromRel: rel, nodes: resolved.nodes }).some((edge) => edge.target === PROJECTION_REL);
      1194:  const reader = judgeReaderDirection({                                               ← 臂 B 调用处
      1195:    source: uiSource,
      1196:    nodes: resolved.nodes,
      1197:    targetExists: targetPresent(REPORT_UI_REL) && targetPresent(PROJECTION_REL) && resolved.nodes.has(PROJECTION_REL),
      1198:  });
      ```

- [x] `target-missing` 是独立取值：把目标常量临时指向不存在的路径，贴该臂 `[fail]` 读数，detail 含 `target-missing` 与期望路径；恢复后同一臂 `[pass]`。再贴一次「真实的模块违规」红读数（临时摘掉该 import 的副本上跑），证明它的 detail **不含** `target-missing` —— 两个失败取值不同（硬规则 3b）。两次读数都要贴命令与 exit code。
      **（a）常量指向不存在的路径**（注释掉以外的唯一改动：`:124` 的常量改成 `…-MOVED-AWAY.ts`）：
      ```
      $ node scripts/analysis/pec-008-009-projection-scale.mjs --check ; echo EXIT=$?
          [fail] pec-008:no-redeclaration — target-missing:1 target-missing: packages/quay/src/semantic/graph/contract/graph-contract-MOVED-AWAY.ts is not present (expected at /data/home/yale/work/quay-worktrees/gap-pec008-…/packages/quay/src/semantic/graph/contract/graph-contract-MOVED-AWAY.ts) — the checker's target constant and the code layout disagree; this is NOT "packages/quay/src/semantic/graph/graph-projection.ts does not import it" (413ms)
          [pass] pec-008:serve-reader — … （同轮不受影响）
      summary: arms=25 pass=24 fail=1 not-evaluated=0 (blocking=0)
      verdict: fail (exit 1)
      EXIT=1
      ```
      恢复（`git checkout -- scripts/analysis/pec-008-009-projection-scale.mjs`）后同臂回到上一条的 `[pass]`。
      **（b）真实的模块违规**（把投影的契约 import 指向同目录的一份**本地副本**，语义仍在、目标变了）：
      ```
      $ grep -n 'import \* as G' packages/quay/src/semantic/graph/graph-projection.ts
      60:import * as G from "./contract/graph-contract-local-copy.ts";
      $ node scripts/analysis/pec-008-009-projection-scale.mjs --check ; echo EXIT=$?
          [fail] pec-008:no-redeclaration — packages/quay/src/semantic/graph/graph-projection.ts has no import edge that RESOLVES to packages/quay/src/semantic/graph/contract/graph-contract.ts (relative imports seen: ./graph-store.ts@L61→…, ./history-query.ts@L62→…, ./theme-identity.ts@L63→…, ./claim-residual.ts@L64→…, ./status-assessment.ts@L65→…, ../../kernel/plain-record.ts@L69→…) — it would be re-deriving that layer (461ms)
      EXIT=1
      ```
      **两个失败取值可区分**：`(a)` 的 detail 以 `target-missing:` 开头并带期望路径、显式否认「does not import」；`(b)` 的 detail **不含** `target-missing`，而是列出解析到的相对 import 边。`judgeResolvedImport` 另外还有 `value` 字段（`target-missing` / `no-import` / `resolved-import`）承担同一区分（硬规则 3b）。
      同样两条取值在测试里被固定成断言（见 AC7）。

- [x] 负臂仍在：注入一条违规 import（或把契约/投影 import 指向本地副本）⇒ 对应臂报红；恢复后转绿。A、B 两臂各贴一对读数。
      A 臂：见 AC4 的（b）—— 契约 import 指向本地副本 ⇒ `[fail] pec-008:no-redeclaration`（exit 1）；`git checkout` 恢复后 `[pass]`（AC2 的读数）。
      B 臂（同样手法，把 report-ui 的投影 import 指向投影的本地副本）：
      ```
      $ grep -n 'import \* as GraphProjection' packages/quay/src/serve/report-ui.ts
      34:import * as GraphProjection from "../semantic/graph/graph-projection-local-copy.ts";
      $ node scripts/analysis/pec-008-009-projection-scale.mjs --check ; echo EXIT=$?
          [fail] pec-008:serve-reader — packages/quay/src/serve/report-ui.ts has no import edge that RESOLVES to packages/quay/src/semantic/graph/graph-projection.ts (relative imports seen: ../report/report-run-store.ts@L33→…, ../report/run-store/types.ts@L35→…, ../report/report-readings.ts@L36→…, ../report/report-preview.ts@L37→…, ../report/report-planner.ts@L38→…, ../report/report-map-reduce.ts@L39→…, ../semantic/semantic-fingerprint.ts@L46→…, ../report/report-snapshot.ts@L40→…, ./view/serve-render.ts@L47→…) — the report surface must read the projection API, not a second reader (69ms)
      summary: arms=25 pass=24 fail=1 not-evaluated=0 (blocking=0)
      EXIT=1
      ```
      恢复后同臂回到 `[pass]`（AC2 读数）。两个方向的读数是同一条命令的前后对照：红不是「臂坏了」，绿也不是「断言放水」。

- [x] 未靠削弱断言转绿：贴 `git diff` 的删除行清单，确认没有删除任何 `arm(` / `asyncArm(` 注册、没有把 `FAIL` 改成 `NOT_EVALUATED`、没有把解析比对换回 `includes`；贴 `grep -c 'arm("pec-008:'`（基线 **15**）、`grep -c 'asyncArm("pec-008:'`（基线 **1**）、`grep -c 'arm("pec-009:'`（基线 **9**）的前后计数，须逐一相等。
      **臂注册计数（改后）**：`arm("pec-008:` = **15**、`asyncArm("pec-008:` = **1**、`arm("pec-009:` = **9** ⇒ 与基线逐一相等（一个注册都没动；本任务只改臂**内部**的判定方式）。
      **`git diff` 删除行清单（`git diff -U0 | grep '^-'`，共 18 行）**：
      ```
       1 -// pec-checker-specifier-resolution.test.mjs — AC-1091 (…).            ← 注释：补 AC-1096
       2 -//   the projection (no cycle, no second source of truth).             ← 注释：补两行说明
       3 -//   read-only endpoints answer from the same `projectView`.           ← 注释：补两行说明
       4 -const PROJECTION_REL = "packages/quay/src/semantic/graph/graph-projection.ts";   ← 改 export（同值）
       5 -const REPORT_UI_REL = "packages/quay/src/serve/report-ui.ts";                    ← 改 export（同值）
       6 -  const importLines = source.split(…)/* ^\s*import */;                ← 下移到「外部图数据库」分支（仍在）
       7 -  for (const required of ["./graph-contract.ts", …]) {                ← 被解析比对取代
       8 -    if (!importLines.some((line) => line.includes(required))) …       ← 被解析比对取代
       9 -  }
      10 -  // One-way dependency: …（旧注释一行）                               ← 注释改写
      11 -    const importsProjection = text                                    ← 被 resolvedRelativeEdges 取代
      12 -      .split(/\r?\n/)                                                  ← 同上
      13 -      .filter((line) => /^\s*import\s/.test(line))                     ← 同上
      14 -      .some((line) => line.includes("graph-projection"));              ← 同上（弱匹配 → 解析目标）
      15 -    ? pass(`redefinitions=… imports the five PEC modules; …`)          ← pass 文案（更强）
      16 -    : fail(problems.join("; "));                                       ← fail 文案（带 target-missing 计数）
      17 -  if (!/from\s+"\.\.\/semantic\/graph-projection\.ts"/.test(uiSource)) …  ← 被 judgeReaderDirection 取代
      18 -    ? pass(`report-ui exports intact …`)                              ← pass 文案（加 reader 读数）
      ```
      **逐项核对**：没有任何 `arm("…")` / `asyncArm("…")` 注册行被删；没有任何 `FAIL` → `NOT_EVALUATED` 的改动；被删的 `includes(...)` 两处都是**换成解析比对**（手臂变强，不是变弱）；`fail(...)` 两条仍返回 `STATE.FAIL`，且 `pec-008:no-redeclaration` 的 fail 文案还多带了 `target-missing:N` 前缀。

- [x] 该检查器已被测试真正执行：`node --test plugin/test/pec-checker-specifier-resolution.test.mjs` 全 pass；贴测试内**实际执行**判据的子进程命令与断言片段，并贴一条负向断言（注入坏输入 ⇒ 断言失败）的运行证据 —— 证明这个测试执行的是判据本身，不是又一层 fixture 回显（硬规则 4 推论三）。
      **（a）全 pass**：
      ```
      $ node --test plugin/test/pec-checker-specifier-resolution.test.mjs
      ✔ the PEC-006/007 judge runs green: --check exits 0 and reports no failing arm
      ✔ the real claim layer's contract import is found by resolver, and the edge is reported
      ✔ the judgment is the RESOLVED target, not the spelling: a .js-extension specifier resolves to the same node
      ✔ negative: the pre-move literal (the 4fafa8377 spelling) no longer resolves ⇒ the arm fails
      ✔ negative: a source with the contract import removed entirely ⇒ the arm fails for the module, not for the checker
      ✔ target-missing: a contract module the resolver cannot see is reported as target-missing, with the expected path
      ✔ the PEC-008/009 judge runs green: --check exits 0, no [fail], and both repaired arms pass on a RESOLVED target
      ✔ the projection's six required modules are each reached by the RESOLVER
      ✔ the judgment is the RESOLVED target: a .js-extension contract specifier resolves to the same node
      ✔ negative arm A: the pre-move contract literal (the 4fafa8377 spelling) no longer resolves ⇒ the arm fails, and NOT as target-missing
      ✔ negative arm A: the contract import removed entirely ⇒ the arm fails for the module, not for the checker
      ✔ negative arm B: report-ui with its projection import removed ⇒ the reader arm fails
      ✔ negative arm B: the PRE-MOVE projection spelling (the exact stale red) no longer resolves ⇒ the arm fails
      ✔ target-missing: one stale constant is reported as target-missing (with the expected path) on arm A and arm B alike
      ℹ tests 14   ℹ pass 14   ℹ fail 0
      ```
      **（b）实际执行判据的子进程命令 + 断言片段**：
      ```js
      const CHECKER_008_009 = path.join(REPO_ROOT, "scripts", "analysis", "pec-008-009-projection-scale.mjs");
      const run = spawnSync(process.execPath, [CHECKER_008_009, "--check"], { cwd: REPO_ROOT, encoding: "utf8", timeout: 300_000 });
      assert.equal(run.status, 0, …);
      assert.ok(!/^\s*\[fail\]/m.test(stdout), …);
      assert.match(stdout, new RegExp(`\\[pass\\] pec-008:no-redeclaration — .*${escapeRe(PROJECTION_CONTRACT_REL)}`), "arm A did not report the resolved contract target");
      assert.match(stdout, new RegExp(`\\[pass\\] pec-008:serve-reader — .*${escapeRe(REPORT_UI_REL)} → ${escapeRe(PROJECTION_REL)}`), "arm B did not report the resolved reader edge");
      assert.match(stdout, /^summary: .*\bfail=0\b/m); assert.match(stdout, /^verdict: pass/m);
      ```
      负向断言直接驱动**臂自己的函数**（`judgeProjectionImports` / `judgeReaderDirection`，臂内部与之一一对应），不是测试里再抄一份判定：
      ```js
      const judged = judgeProjectionImports({ source: stale /* 4fafa8377 拼法 */, nodes: NODES });
      assert.equal(judged.problems.length, 1, …); assert.match(judged.problems[0], /no import edge that RESOLVES to/);
      assert.doesNotMatch(judged.problems[0], /target-missing/, "a real 'no such import' must not borrow the target-missing value");
      const moved = judgeReaderDirection({ source: staleUi, nodes: NODES });
      assert.equal(moved.state, "fail"); assert.equal(moved.value, "no-import");
      ```
      **（c）注入坏输入 ⇒ 断言失败的运行证据**（把判据临时改成恒真：在 `judgeResolvedImport` 的 `hits` 计算后插一条无条件 `PASS` 返回）：
      ```
      $ node --test plugin/test/pec-checker-specifier-resolution.test.mjs
      ✖ negative arm A: the pre-move contract literal (the 4fafa8377 spelling) no longer resolves ⇒ the arm fails, and NOT as target-missing
      ✖ negative arm A: the contract import removed entirely ⇒ the arm fails for the module, not for the checker
      ✖ negative arm B: report-ui with its projection import removed ⇒ the reader arm fails
      ✖ negative arm B: the PRE-MOVE projection spelling (the exact stale red) no longer resolves ⇒ the arm fails
      ℹ tests 14   ℹ pass 9   ℹ fail 5
      ```
      ⇒ 这个测试咬的是判据本身（恒真化立刻变红），不是 fixture 回显。读数后 `git checkout --` 恢复，判据回到全绿。

- [x] 红没有迁移到邻居：改动后逐条实跑 AC-1088 / AC-1089 / AC-1090 / AC-1091 / AC-1093 的判据，贴每条的命令与 exit code（均 0），并说明 `pec-003-005` / `pec-006-007` 两份判据文件未被改动（贴 `git diff --stat`）。
      ```
      $ for ac in AC-1088 AC-1089 AC-1090 AC-1091 AC-1093; do sh -c "$(cat /tmp/$ac.sh)"; echo "$ac EXIT=$?"; done
      AC-1088 EXIT=0   out= pec-001 boundary audit — docs/analysis/pec-001-boundary-audit.json …   (wall 0.43s)
      AC-1089 EXIT=0   out= pec-002 graph contract · repo=…/gap-pec008-… · doc=docs/references/pec-graph-contract…  (wall 0.49s)
      AC-1090 EXIT=0   out= pec-003..005 graph history · … [pass] …                              (wall 0.60s)
      AC-1091 EXIT=0   out= pec-006..007 residual decision · … [pass] …                          (wall 0.55s)
      AC-1093 EXIT=0   out= pec-010 cockpit handoff · …                                           (wall 3.56s)
      ```
      五条邻居全部 exit 0 ⇒ 没有把红从 AC-1092 挪到别处。
      **改动面只有两个文件**：
      ```
      $ git diff --stat develop...HEAD     # = 本任务提交 1374fe9e5
       .../test/pec-checker-specifier-resolution.test.mjs | 151 +++++++++++++++-
       scripts/analysis/pec-008-009-projection-scale.mjs  | 188 +++++++++++++++++++--
       2 files changed, 321 insertions(+), 18 deletions(-)
      ```
      `scripts/analysis/pec-003-005-graph-history.mjs` 与 `scripts/analysis/pec-006-007-residual-decision.mjs` **都不在 diff 里**（未被改动）。
      **同原则的其它适用点（硬规则 5b，同一载体 grep）**：`grep -n 'includes("graph-projection")\|endsWith("graph-projection.ts")'` 在本判据文件里改前命中 2 处 —— `:499`（本臂，已改为解析比对）与 `:1558`（`pec-009:no-external-db` 臂：`specifiers.some((s) => s.endsWith("graph-projection.ts"))`）。后者**不修**并在此登记：它是 PEC-009 段另一条臂、失败方向是「放行」而非「假红」（搬家后仍然通过），且本任务的 AC 只覆盖 `pec-008` 的两条臂；把它并进来会改动另一个 segment 的读数面。⇒ 记为 observation，不是本任务缺口。

- [x] `bash scripts/test.sh --for-task gap-pec008-checker-pins-moved-projection-specifiers` 通过；贴 summary 行与 exit code。
      ```
      $ bash scripts/test.sh --for-task gap-pec008-checker-pins-moved-projection-specifiers --allow-thin ; echo EXIT=$?
      …
      ✔ the PEC-008/009 judge runs green: --check exits 0, no [fail], and both repaired arms pass on a RESOLVED target (1825ms)
      ✔ target-missing: one stale constant is reported as target-missing (with the expected path) on arm A and arm B alike (5ms)
      …
      ℹ tests 14   ℹ suites 0   ℹ pass 14   ℹ fail 0   ℹ cancelled 0   ℹ skipped 0   ℹ todo 0
      tmp-root-telemetry: root=/tmp/quay-suite-663429-Vdrkdg created=52 reaped=52 leaked=0 evaluated=true
      EXIT=0
      ```
      （`--allow-thin` 是本任务 3 个 Touches 只解析出 1 个测试文件时的 scoped 门约定旋钮；选择器如实报告 `test-selection-thin 1/3`，suite 本身 14/14 绿。）
      首次运行曾被 `PREBUILT_DIST_MISSING`（exit 3，**未评估**而非红）挡住 —— 本 worktree 无预构建 dist；按驱动同一入口 `ensurePrebuiltDist`（worker-fan-in.ts）产出 dist（`{"ok":true,"source":"fresh-build","buildDistMs":701}`）后复跑即上表。

## DoD

- AC-1096 的判据在**改动后的真实工作树**上 exit 0，且命令原文 + stdout + exit code 逐字贴进任务体（读者可复现），不是「应当会绿」。
- 两条修复臂的判定建立在**解析后的目标**上，`target-missing` 与「模块违规」是两个可区分的取值 —— 下次合法搬家只让一个常量失配，并且以它自己的形状红出来（硬规则 3b / 4c）。
- 反证方向有产物：`target-missing` 与「注入违规」两个方向的红读数都贴进任务体，证明这次修的是**测量方式**而不是把判据改松（硬规则 4 推论四：若「模块真的不再 import」为真，结果必须不同）。
- 判据由 scoped suite **执行**并绿（不是被 fixture 证明「能产出读数」），因此这份臂套件不会再在无人执行的情况下烂掉（硬规则 4 推论三）。
- 5 条邻居 achieved AC 的判据读数逐条不变，红没有从 AC-1092 迁移到别处。

## Touches

- scripts/analysis/pec-008-009-projection-scale.mjs
- plugin/test/pec-checker-specifier-resolution.test.mjs
- tasks/gap-pec008-checker-pins-moved-projection-specifiers.md

## Dark axis (ADR-007)

- L_D import-graph ratchet（`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --check --root <WT>`，在本任务 worktree 的 HEAD 上跑）：files=830 edges=2751 valueSccs=0 typeSccs=0 reverseEdges=0 gateLayerViolations=0 → PASS。本任务新增的那条边（`scripts/analysis/pec-008-009-projection-scale.mjs` → `plugin/scripts/import-graph-check.ts`，与上一轮 `pec-006-007` 同一方向）不引入环、不引入 gate-layer 违规。
