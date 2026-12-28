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

- [ ] AC-1096 自己的判据（原文取自 `goal show AC-1096 --json` 的 `criterion`，`sh -c` 在真实工作树上跑）exit 0 且 stdout 打印 `{"judged":6,"notEvaluated":0}`；贴命令原文、stdout 原文、exit code 与 wall time。⚠️ 这一条是承重臂：它的作用域是**整个 achieved GOAL-931 集合**，不是 AC-1092 一条。
- [ ] `node scripts/analysis/pec-008-009-projection-scale.mjs --check` exit 0，`summary:` 行 `fail=0`、`verdict: pass`；逐字贴 `pec-008:no-redeclaration` 与 `pec-008:serve-reader` 两条 `[pass]` 行原文（含它们报出的解析后目标路径）。
- [ ] 断言位已无过期字面量：贴 `grep -n '\./graph-contract\.ts"' scripts/analysis/pec-008-009-projection-scale.mjs` 与 `grep -n 'semantic/graph-projection\.ts' scripts/analysis/pec-008-009-projection-scale.mjs` 的命中数与前 3 条原文，并说明哪一条是「新路径常量」（允许存在）哪一条是旧的断言字面量（必须为 0）；贴改写后的行原文（解析比对调用处 + 常量定义处）。
- [ ] `target-missing` 是独立取值：把目标常量临时指向不存在的路径，贴该臂 `[fail]` 读数，detail 含 `target-missing` 与期望路径；恢复后同一臂 `[pass]`。再贴一次「真实的模块违规」红读数（临时摘掉该 import 的副本上跑），证明它的 detail **不含** `target-missing` —— 两个失败取值不同（硬规则 3b）。两次读数都要贴命令与 exit code。
- [ ] 负臂仍在：注入一条违规 import（或把契约/投影 import 指向本地副本）⇒ 对应臂报红；恢复后转绿。A、B 两臂各贴一对读数。
- [ ] 未靠削弱断言转绿：贴 `git diff` 的删除行清单，确认没有删除任何 `arm(` / `asyncArm(` 注册、没有把 `FAIL` 改成 `NOT_EVALUATED`、没有把解析比对换回 `includes`；贴 `grep -c 'arm("pec-008:'`（基线 **15**）、`grep -c 'asyncArm("pec-008:'`（基线 **1**）、`grep -c 'arm("pec-009:'`（基线 **9**）的前后计数，须逐一相等。
- [ ] 该检查器已被测试真正执行：`node --test plugin/test/pec-checker-specifier-resolution.test.mjs` 全 pass；贴测试内**实际执行**判据的子进程命令与断言片段，并贴一条负向断言（注入坏输入 ⇒ 断言失败）的运行证据 —— 证明这个测试执行的是判据本身，不是又一层 fixture 回显（硬规则 4 推论三）。
- [ ] 红没有迁移到邻居：改动后逐条实跑 AC-1088 / AC-1089 / AC-1090 / AC-1091 / AC-1093 的判据，贴每条的命令与 exit code（均 0），并说明 `pec-003-005` / `pec-006-007` 两份判据文件未被改动（贴 `git diff --stat`）。
- [ ] `bash scripts/test.sh --for-task gap-pec008-checker-pins-moved-projection-specifiers` 通过；贴 summary 行与 exit code。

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
