---
id: gap-pec-checkers-pin-pre-move-import-specifiers
title: PEC 判据把重构前的相对 import 字面量钉死（graph/contract/ 搬迁后 3 份判据 5 臂转红，含
  AC-1091）——改为解析后比对目标路径
status: todo
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1091
---
## Proposal

### 本轮逐字实测（2026-12-28，本机，不是台账尾巴）

```
$ node scripts/analysis/pec-006-007-residual-decision.mjs --check ; echo EXIT=$?
    [pass] pec-006:surface … [fail] pec-006:no-redeclaration — packages/quay/src/semantic/graph/claim-residual.ts does not import ./graph-contract.ts (395ms)
    … 其余 16 臂全 pass …
summary: arms=18 pass=17 fail=1 not-evaluated=0 (blocking=0)
verdict: fail (exit 1)
EXIT=1

$ node scripts/analysis/pec-003-005-graph-history.mjs --check        ⇒ arms=31 pass=29 fail=2 verdict: fail (exit 1)
    [fail] pec-003:no-external-backend — unexpected import "../../kernel/frontmatter.ts" … "../../kernel/plain-record.ts" … "../../kernel/sha256.ts" … "../semantic-fingerprint.ts" … "./contract/graph-contract.ts" (the store may depend only on node:* and its semantic/kernel neighbours)
    [fail] pec-005:no-external-backend — unexpected import "../../kernel/sha256.ts" … "../semantic-fingerprint.ts" … "./contract/graph-contract.ts" (semantic siblings + the sha256 kernel leaf only)

$ node scripts/analysis/pec-008-009-projection-scale.mjs --check      ⇒ arms=25 pass=23 fail=2 verdict: fail (exit 1)
    [fail] pec-008:no-redeclaration — the projection does not import ./graph-contract.ts — it would be re-deriving that layer
    [fail] pec-008:serve-reader — report-ui does not read the projection API
```

**被报红的那一条消息是假的。** 判据说「claim-residual.ts 没有 import graph-contract.ts」，而该文件的真实 import 是：

```
packages/quay/src/semantic/graph/claim-residual.ts:45  } from "./contract/graph-contract.ts";
packages/quay/src/semantic/graph/claim-residual.ts:57  } from "./contract/graph-contract.ts";
```

它**确实** import 了共享契约。红的是**判据钉的那个字面量**，不是被断言的对象。

### 成因：一次合法搬家的「半个更新」

commit `4fafa8377`（`refactor(semantic): extract semantic/graph/ …`，2026-12-28 22:08 +0800）按例行架构发现
`god-package-semantic-291-entities` 把语义包拆层：

| 旧位置 | 新位置 |
|---|---|
| `packages/quay/src/semantic/graph-contract.ts` | `packages/quay/src/semantic/graph/contract/graph-contract.ts` |
| `packages/quay/src/semantic/{graph-store,claim-residual,status-assessment,…}.ts` | `packages/quay/src/semantic/graph/…` |

该提交的 message 自己列出「Callers updated: serve/report-ui.ts, 7 plugin/test PEC tests, 5 scripts/analysis」——
**它更新的是真实的 import 语句，没有更新判据臂里【断言用的】specifier 字面量**。于是被断言的对象搬走了，
判据里的常量留在原地：两者不再指同一件事，而判据照样给出一个和「模块违规」同形的红（硬规则 4c：判据点名的量没穿过
中间层；4b：这个量已经不再反映实际）。

### 病灶清单（硬规则 5b：成簇，不止被报出来的那一个）

同一提交、同一病根，**8 行 11 处过期字面量 / 3 份判据 / 5 条红臂**：

| # | 文件:行 | 断言里的过期字面量 | 当前真值 | 红臂 |
|---|---|---|---|---|
| 1 | `pec-006-007-residual-decision.mjs:372` | `from "./graph-contract.ts"` | `from "./contract/graph-contract.ts"` | `pec-006:no-redeclaration` |
| 2 | `pec-003-005-graph-history.mjs:842` | `spec === "./graph-contract.ts"` | `"./contract/graph-contract.ts"` | `pec-003:no-external-backend` |
| 3 | 同上 `:843` | `"./semantic-fingerprint.ts"` | `"../semantic-fingerprint.ts"` | 同上 |
| 4 | 同上 `:844` | `"../kernel/sha256.ts"` | `"../../kernel/sha256.ts"` | 同上 |
| 5 | 同上 `:845` | `"../kernel/frontmatter.ts"` | `"../../kernel/frontmatter.ts"` | 同上 |
| 6 | 同上 `:849` | `"../kernel/plain-record.ts"` | `"../../kernel/plain-record.ts"` | 同上 |
| 7 | 同上 `:1978` | `"./graph-contract.ts"` / `"./semantic-fingerprint.ts"` / `"../kernel/sha256.ts"`（3 处） | `"./contract/graph-contract.ts"` / `"../semantic-fingerprint.ts"` / `"../../kernel/sha256.ts"` | `pec-005:no-external-backend` |
| 8 | `pec-008-009-projection-scale.mjs:490` | required 列表里的 `"./graph-contract.ts"`（其余 5 项仍是同级，未过期） | `"./contract/graph-contract.ts"` | `pec-008:no-redeclaration` |
| 9 | `pec-008-009-projection-scale.mjs:1045` | `/from\s+"\.\.\/semantic\/graph-projection\.ts"/` | `report-ui.ts:34` = `from "../semantic/graph/graph-projection.ts"` | `pec-008:serve-reader` |

对照未过期、仍绿的同类断言（证明不是「所有拼写都坏了」）：`pec-003-005-graph-history.mjs:416` 用的是
`spec.endsWith("/graph-contract.ts")` —— 它对新路径仍然成立，所以 `pec-003:consumer-*` 一直是绿的。
**这条对照同时说明了正确修法的形状：比【解析后的目标】，不比【字面量拼写】。**

### 为什么上一轮「修复」没顶住（本任务必须写清的那半句）

PEC-006 / PEC-007 是同一个 AC 的上一轮交付，2026-12-28T10:45:13Z 由 goal-driver 判 `achieved`。
它们交付时是真的绿：判据的常量与当时的布局一致。**四个小时之后**（14:08Z）`4fafa8377` 搬走了被断言的文件。
这不是「上一轮写错了」，而是**判据的常量与代码布局之间存在一条无人维护的耦合**——布局变，常量不变，判据从
「合格」直接翻到「不合格」，而中间没有任何一步报告这件事。

### 为什么现有测试没拦住

`grep -rn "residual-decision.mjs" plugin/test/` 只命中 `pec-status-assessment.test.mjs:48` 与
`pec-claim-residual.test.mjs:51` 的 **import 语句**：测试导入了判据的 fixture 与函数，**从不执行
`--check` 臂套件**。所以臂可以烂掉而 `plugin/test/pec-*.test.mjs` 全绿（`4fafa8377` 的读数：97 pass）。
这是「判据无人执行」而非「测试不足」——补的应该是**执行这些判据的测试**，不是更多 fixture。

<!-- dedup-ref -->
同 AC 的关联记录：`PEC-006` / `PEC-007`（均 `done`，`goal_ac: AC-1091`）。按 `done ≠ 现在为真`，本任务不是重复立案；
同机制的更早两次实例是 `gap-ac237-criterion-stale-acceptance-runner-moved` / `gap-ac353-criterion-pins-moved-acceptance-runner-path`，
两次都只是就地改常量，**机制没变**——所以第三次照样发生。

### 修法方向（不放松断言，只换测量方式）

1. **解析后比对目标路径，禁止再写相对字面量。** 复用仓库里已有的仪器而不是手搓：
   `plugin/scripts/import-graph-check.ts` 已导出 `normalizeRelativeSpecifier(fromRel, spec)`、
   `extractImports(src)`、`resolveSpecifier(fromRel, spec, nodes)`（有 `isDirectEntry` 守卫，import 无副作用）。
   判据改成「该模块的 import 里存在一条边，其【解析后的仓库相对路径】等于契约模块的路径」。
2. **`no-external-backend` 的白名单改成绝对目标集合**（`packages/quay/src/kernel/sha256.ts`、`…/frontmatter.ts`、
   `…/plain-record.ts`、`packages/quay/src/semantic/semantic-fingerprint.ts`、`packages/quay/src/semantic/graph/contract/graph-contract.ts`），
   而不是「相对当前模块的拼写」。下次搬家只需改**一个常量**，且改错会立刻红。
3. **目标不存在必须报成独立取值**（硬规则 3b）：契约模块路径解析不到时，臂的 detail 必须是
   `target-missing`（带上期望路径），**不得**与「模块没有 import 契约」共用同一条消息——后者会再次把「判据自己坏了」
   伪装成「模块违规」。
4. **每个改写后的谓词保留负臂**（硬规则 4 推论四）：注入一条违规 import 必须让它变红；只做正臂等于把判据改成恒真。
5. **补一个执行判据的测试** `plugin/test/pec-checker-import-specifiers.test.mjs`：在临时副本上跑三份判据的
   `--check`，断言 exit 0 且输出无 `[fail]`；并对至少一条注入的违规断言红。这样「判据自己也受测」。
6. **⛔ 不得通过删除臂、降级为 `not-evaluated`、或把断言改写成 `includes` 之类的弱匹配来转绿。** 语义断言
   （「这一层 import 共享契约 / 不 import 后端」）一个字都不改。

### 范围说明

AC-1091 的判据只有第 1 条（`pec-006-007-residual-decision.mjs --check`）。另外两份判据的红**同一提交、同一病根**，
且它们的 AC 也是 GOAL-931 的活判据；只修第 1 条会让下一轮为兄弟 AC 重复立同样的案。因此本任务一并修
（硬规则 5b：修一个实例后须在同一载体里查其它适用点）。

## AC

- [ ] `node scripts/analysis/pec-006-007-residual-decision.mjs --check` exit 0，`summary:` 行 `fail=0`，`verdict: pass`；贴该 summary 行原文与 `pec-006:no-redeclaration` 的 `[pass]` 行原文。
- [ ] `node scripts/analysis/pec-003-005-graph-history.mjs --check` exit 0 且 `verdict: pass`；贴 `pec-003:no-external-backend`、`pec-005:no-external-backend` 两条 `[pass]` 行原文。
- [ ] `node scripts/analysis/pec-008-009-projection-scale.mjs --check` exit 0 且 `verdict: pass`；贴 `pec-008:no-redeclaration`、`pec-008:serve-reader` 两条 `[pass]` 行原文。
- [ ] 三份判据里已无【断言位】的过期相对字面量：对清单第 1-9 项各贴一条 `grep -n`，命中数全为 0；并贴改写后每一处的行原文（≥3 条，含 `:842`、`:1978`、`:1045` 三处）。
- [ ] 断言改为解析后比对目标：贴出「注入一条指向不存在路径的常量」时的红读数，detail 含 `target-missing` 与期望路径；恢复后同一臂转绿 —— 贴两次读数（证明 `target-missing` 与「模块违规」是两个取值）。
- [ ] 负臂仍在：向被检模块注入一条违规 import（`no-external-backend` 注入 `./graph-store.ts`；`no-redeclaration` 注入本地重声明或把契约 import 指到本地副本），对应臂报红；贴红读数与恢复后的绿读数。
- [ ] 未靠削弱断言转绿：贴 `git diff` 中三份判据的「删除行」清单，确认没有删除任何 `arm(` 注册、没有把任何 `FAIL` 改成 `NOT_EVALUATED`；并贴 `grep -c 'arm("' ` 前后计数相等。
- [ ] `node --test plugin/test/pec-checker-import-specifiers.test.mjs` 全 pass；该测试确实执行了三份判据的 `--check`（贴测试内调用命令与断言片段），并对一条注入违规断言红。
- [ ] `bash scripts/test.sh --for-task gap-pec-checkers-pin-pre-move-import-specifiers` 通过（贴 summary 行与 exit code）。
- [ ] 改动面只含三份判据 + 新测试 + 本任务文件：贴 `git diff --stat`，无 `packages/**` 生产模块改动。

## DoD

- 三份判据在**改动后的工作树**上实测全绿，criterion 原命令 `node scripts/analysis/pec-006-007-residual-decision.mjs --check`
  在本任务 worktree 内 exit 0 —— 读数（命令原文 + exit code + summary 行）逐字贴进任务体，不是「应当会绿」。
- 反证方向也有产物：`target-missing` 臂与「注入违规」臂两次红读数贴进任务体，证明这次修的是**测量方式**，
  不是把判据改松（硬规则 4 推论四：若「模块仍违规」为真，结果必须不同）。
- 新测试进入 scoped suite 并通过；它执行的是判据本身（`--check`），不是又一层 fixture 回显（硬规则 4 推论三）。
- 判据的常量与代码布局的耦合降为**单点**：下次搬家只需改一个目标路径常量，改错会以 `target-missing` 红出来，
  而不是以「模块违规」的形状误报。

## Touches

- scripts/analysis/pec-006-007-residual-decision.mjs
- scripts/analysis/pec-003-005-graph-history.mjs
- scripts/analysis/pec-008-009-projection-scale.mjs
- plugin/test/pec-checker-import-specifiers.test.mjs
- tasks/gap-pec-checkers-pin-pre-move-import-specifiers.md
