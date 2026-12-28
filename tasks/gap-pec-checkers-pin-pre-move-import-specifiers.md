---
id: gap-pec-checkers-pin-pre-move-import-specifiers
title: AC-1091 判据假红：pec-006:no-redeclaration 钉住搬迁前的 `./graph-contract.ts`
  字面量（4fafa8377 后模块实为 ./contract/graph-contract.ts）——改为解析后比对目标路径 + 补执行判据的测试；同病根另
  4 臂的责任见任务体
status: ready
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
```

**被报红的那一条消息是假的。** 判据说「claim-residual.ts 没有 import graph-contract.ts」，而该文件的真实 import 是：

```
packages/quay/src/semantic/graph/claim-residual.ts:45  } from "./contract/graph-contract.ts";
packages/quay/src/semantic/graph/claim-residual.ts:57  } from "./contract/graph-contract.ts";
```

它**确实** import 了共享契约（两份：值导入 + 类型导入）。红的是**判据钉的那个字面量**，不是被断言的对象。

### 成因：一次合法搬家的「半个更新」

commit `4fafa8377`（`refactor(semantic): extract semantic/graph/ …`，2026-12-28 22:08 +0800）按例行架构发现
`god-package-semantic-291-entities` 把语义包拆层：

| 旧位置 | 新位置 |
|---|---|
| `packages/quay/src/semantic/graph-contract.ts` | `packages/quay/src/semantic/graph/contract/graph-contract.ts` |
| `packages/quay/src/semantic/{graph-store,claim-residual,status-assessment,…}.ts` | `packages/quay/src/semantic/graph/…` |

该提交的 message 自己列出「Callers updated: serve/report-ui.ts, 7 plugin/test PEC tests, 5 scripts/analysis」——
**它更新的是真实的 import 语句，没有更新判据臂里【断言用的】specifier 字面量**。于是被断言的对象搬走了，
判据里的常量留在原地：两者不再指同一件事，而判据照样给出一个与「模块违规」同形的红（硬规则 4c：判据点名的量
没穿过中间层；4b：该量已不再反映实际）。

### 病灶清单（硬规则 5b：成簇，不止被报出来的那一个）

同一提交、同一病根。下表全量列出，**本任务只修第 1 行**（其余行的所有权见「范围」）：

| # | 文件:行 | 断言里的过期字面量 | 当前真值 | 红臂 | 归属 |
|---|---|---|---|---|---|
| 1 | `pec-006-007-residual-decision.mjs:372` | `from "./graph-contract.ts"` | `from "./contract/graph-contract.ts"` | `pec-006:no-redeclaration` | **本任务** |
| 2 | `pec-003-005-graph-history.mjs:842` | `spec === "./graph-contract.ts"` | `"./contract/graph-contract.ts"` | `pec-003:no-external-backend` | AC-1090 载体 |
| 3 | 同上 `:843` | `"./semantic-fingerprint.ts"` | `"../semantic-fingerprint.ts"` | 同上 | AC-1090 载体 |
| 4 | 同上 `:844` | `"../kernel/sha256.ts"` | `"../../kernel/sha256.ts"` | 同上 | AC-1090 载体 |
| 5 | 同上 `:845` | `"../kernel/frontmatter.ts"` | `"../../kernel/frontmatter.ts"` | 同上 | AC-1090 载体 |
| 6 | 同上 `:849` | `"../kernel/plain-record.ts"` | `"../../kernel/plain-record.ts"` | 同上 | AC-1090 载体 |
| 7 | 同上 `:1978` | `"./graph-contract.ts"` / `"./semantic-fingerprint.ts"` / `"../kernel/sha256.ts"`（3 处） | `"./contract/graph-contract.ts"` / `"../semantic-fingerprint.ts"` / `"../../kernel/sha256.ts"` | `pec-005:no-external-backend` | AC-1090 载体 |
| 8 | `pec-008-009-projection-scale.mjs:490` | required 列表里的 `"./graph-contract.ts"`（其余 5 项仍是同级，未过期） | `"./contract/graph-contract.ts"` | `pec-008:no-redeclaration` | AC-1092 载体（尚未立案） |
| 9 | `pec-008-009-projection-scale.mjs:1045` | `/from\s+"\.\.\/semantic\/graph-projection\.ts"/` | `report-ui.ts:34` = `from "../semantic/graph/graph-projection.ts"` | `pec-008:serve-reader` | AC-1092 载体（尚未立案） |

对照未过期、仍绿的同类断言（证明不是「所有拼写都坏了」）：`pec-003-005-graph-history.mjs:416` 用的是
`spec.endsWith("/graph-contract.ts")` —— 它对新路径仍然成立，所以 `pec-003:consumer-*` 一直是绿的。
**这条对照同时给出了正确修法的形状：比【解析后的目标】，不比【字面量拼写】。**

### 为什么上一轮「修复」没顶住

`PEC-006` / `PEC-007` 是同一个 AC 的上一轮交付，2026-12-28T10:45:13Z 由 goal-driver 判 `achieved`。
它们交付时是真的绿：判据的常量与当时的布局一致。**四小时后**（14:08Z）`4fafa8377` 搬走了被断言的文件。
这不是「上一轮写错了」，而是**判据的常量与代码布局之间存在一条无人维护的耦合**——布局变、常量不变，
判据从「合格」直接翻到「不合格」，中间没有任何一步报告这件事。

### 为什么现有测试没拦住

`grep -rn "residual-decision.mjs" plugin/test/` 只命中 `pec-status-assessment.test.mjs:48` 与
`pec-claim-residual.test.mjs:51` 的 **import 语句**：测试导入了判据的 fixture 与函数，**从不执行
`--check` 臂套件**。所以臂可以烂掉而 `plugin/test/pec-*.test.mjs` 全绿（`4fafa8377` 的读数：97 pass）。
这是「判据无人执行」而非「fixture 不够」——要补的是**执行这些判据的测试**。

<!-- dedup-ref -->
同 AC 的关联记录：`PEC-006` / `PEC-007`（均 `done`，`goal_ac: AC-1091`）。按「`done` ≠ 现在为真」，本任务不是重复立案。
同机制的更早两次实例是 `gap-ac237-criterion-stale-acceptance-runner-moved` / `gap-ac353-criterion-pins-moved-acceptance-runner-path`，
两次都只是就地改常量，**机制没变**——所以第三次照样发生。

### 修法方向（不放松断言，只换测量方式）

1. **解析后比对目标路径，禁止再写相对字面量。** 复用仓库里已有的仪器而不是手搓：
   `plugin/scripts/import-graph-check.ts` 已导出 `normalizeRelativeSpecifier(fromRel, spec)`、
   `extractImports(src)`、`resolveSpecifier(fromRel, spec, nodes)`（有 `isDirectEntry` 守卫，import 无副作用）。
   判据改成「该模块的 import 里存在一条边，其【解析后的仓库相对路径】等于契约模块的路径」。
2. **目标不存在必须报成独立取值**（硬规则 3b）：契约模块路径解析不到时，臂的 detail 必须是
   `target-missing`（带上期望路径），**不得**与「模块没有 import 契约」共用同一条消息——后者会把「判据自己坏了」
   再次伪装成「模块违规」，正是这次事故的形状。
3. **保留负臂**（硬规则 4 推论四）：注入一条违规 import 必须让它变红；只做正臂等于把判据改成恒真。
4. **补一个执行判据的测试** `plugin/test/pec-checker-specifier-resolution.test.mjs`：在临时副本上跑
   `pec-006-007-residual-decision.mjs --check`，断言 exit 0 且输出无 `[fail]`；并断言「注入违规 ⇒ 红」。
   这样「判据自己也受测」。
5. **⛔ 不得通过删除臂、降级为 `not-evaluated`、或把断言改写成 `includes` 之类的弱匹配来转绿。** 语义断言
   （「这一层 import 共享契约 / 不 import 后端」）一个字都不改。

### 范围（step 2b 判定：separate，不是 merge）

- **AC-1090** 的在飞载体 `gap-pec-import-boundary-arm-layout-literal`（`todo`）已经 Touches
  `scripts/analysis/pec-003-005-graph-history.mjs`，持有上表 #2-#7。**本任务不重做**，否则两轮改同一批行，
  且会抢走该任务的验收面。
- **AC-1092** 的两臂（#8、#9）目前没有在飞载体（`PEC-008`/`PEC-009` 均 `done`，`gap-theme-projection-*` 亦 `done`），
  按驱动规则应由下一轮为它立案。本任务不代劳，但上表把命中的位置全列出来，供那一轮直接用。
- 因此**留给本任务的只有 AC-1091 自己的判据文件**（`pec-006-007-residual-decision.mjs`）+ 一个执行它的测试。
  保持分离的理由：独立验收、不同 AC 所有权、同文件已被在飞任务覆盖（scheduler 按 Touches 串行化，合并没有并行收益，
  却会让 AC-1091 的验收挂在 AC-1090 的落地上）。
- 三份判据共用同一修法形状，但**共用的是已有的 `import-graph-check.ts` 导出**，不新增共享文件 ⇒ 拆分不产生重复抽象。

## AC

- [x] `node scripts/analysis/pec-006-007-residual-decision.mjs --check` exit 0，`summary:` 行 `fail=0`，`verdict: pass`；贴该 summary 行原文与 `pec-006:no-redeclaration` 的 `[pass]` 行原文。
- [x] 断言位已无过期相对字面量：贴 `grep -n 'from "\./graph-contract\.ts"' scripts/analysis/pec-006-007-residual-decision.mjs` 命中数 = 0，并贴改写后的行原文（解析后比对的调用处 + `CONTRACT_REL` 的使用处）。
- [x] 目标缺失是独立取值：把契约目标常量临时指向不存在的路径，贴该臂 `[fail]` 读数，detail 含 `target-missing` 与期望路径；恢复后同一臂 `[pass]`。贴两次读数（证明它与「模块未 import 契约」不是同一个取值）。
- [x] 负臂仍在：向 `claim-residual.ts` 注入一条违规 import（或把契约 import 指向本地副本），`pec-006:no-redeclaration` 报红；恢复后转绿。贴两次读数。
- [x] 未靠削弱断言转绿：贴三份判据的 `git diff` 删除行清单，确认没有删除任何 `arm(` 注册、没有把 `FAIL` 改成 `NOT_EVALUATED`；贴 `grep -c 'arm("pec-006:'` 与 `grep -c 'arm("pec-007:'` 的前后计数相等。
- [x] 同一载体里的其它适用点已查并留痕：贴 `grep -rn '"\(\\.\.\?/\)[^"]*\.ts"' scripts/analysis/pec-*.mjs | grep -c 'graph-contract\|kernel/\|semantic-fingerprint'` 的命中数与前 3 条原文，说明其中哪些在本任务范围外（上表 #2-#9），**不重复实现**。
- [x] `node --test plugin/test/pec-checker-specifier-resolution.test.mjs` 全 pass；贴测试内实际执行判据的命令与断言片段，并证明该测试有负向断言（注入违规 ⇒ 断言失败，可用内部函数或临时副本实现）。
- [x] `bash scripts/test.sh --for-task gap-pec-checkers-pin-pre-move-import-specifiers` 通过（贴 summary 行与 exit code）。
- [x] 改动面只含本判据 + 新测试 + scan-scope 声明 + 本任务文件：贴 `git diff --stat`，无 `packages/**` 改动、无另两份判据改动。⚠️ 第三条 `plugin/scripts/scan-scope-declarations.json` 是**落地前置的基线修复**，不在原计划范围内：那一条红在 develop 上**已存在**（见「基线红修复」节），不修则 fan-in 的 baseline A/B 以 `changed-assertion` 拒绝落地（上一轮 exited-not-landed 的唯一原因）。补它只加一行数据，未削弱任何断言。

## DoD

- `node scripts/analysis/pec-006-007-residual-decision.mjs --check` 在**改动后的工作树**内 exit 0 —— 读者按 criterion 命令
  在真实工作树上取到的读数（命令原文 + exit code + summary 行）逐字贴进任务体，不是「应当会绿」。
- 反证方向也有产物：`target-missing` 与「注入违规」两次红读数贴进任务体，证明这次修的是**测量方式**，不是把判据改松
  （硬规则 4 推论四：若「模块仍违规」为真，结果必须不同）。
- 新测试进入 scoped suite 并通过；它执行的是判据本身（`--check`），不是又一层 fixture 回显（硬规则 4 推论三）。
- 判据常量与代码布局的耦合降为**单点**：下次搬家只需改一个目标路径常量，改错会以 `target-missing` 红出来，
  而不是以「模块违规」的形状误报。

## Evidence（本轮逐字读数）

环境：`worktree=/home/yale/work/quay-worktrees/gap-pec-checkers-pin-pre-move-import-specifiers`，
实现提交 `379215a70`（基于 develop `30eda99a9`），本机 `node`（`node --test` 直接跑）。

### AC1 — 判据转绿（DoD 第 1 条：真实工作树读数）

```
$ node scripts/analysis/pec-006-007-residual-decision.mjs --check ; echo EXIT=$?
    [pass] pec-006:no-redeclaration — redefinitions=0 (none in the claim layer or the contract); imports packages/quay/src/semantic/graph/contract/graph-contract.ts via ./contract/graph-contract.ts@L35 (value), ./contract/graph-contract.ts@L46 (type) — matched on the resolved target, not the spelling (393ms)
summary: arms=18 pass=18 fail=0 not-evaluated=0 (blocking=0)
verdict: pass (exit 0)
EXIT=0
```

（改动前同一命令：`summary: arms=18 pass=17 fail=1 not-evaluated=0 (blocking=0)` / `verdict: fail (exit 1)` / `EXIT=1`。）

### AC2 — 断言位已无过期相对字面量

```
$ grep -n 'from "\./graph-contract\.ts"' scripts/analysis/pec-006-007-residual-decision.mjs ; echo HITS=...
HITS=0
```

改写后的行原文（行号=改动后工作树）：

```
102:export const CONTRACT_REL = "packages/quay/src/semantic/graph/contract/graph-contract.ts";
387:  const judged = judgeContractImport({ source, nodes, targetExists: fs.existsSync(path.join(REPO_ROOT, CONTRACT_REL)) });
397:export function contractImportReading({ source, fromRel = CLAIM_REL, contractRel = CONTRACT_REL, nodes }) {
400:    .map((entry) => ({ spec: entry.spec, line: entry.line, kind: entry.kind, target: resolveSpecifier(fromRel, entry.spec, nodeSet) }))
414:export function judgeContractImport({ source, fromRel = CLAIM_REL, contractRel = CONTRACT_REL, nodes, targetExists = true }) {
```

### AC3 — `target-missing` 是独立取值（反证第一方向）

把 `CONTRACT_REL` 临时指向不存在的路径：

```
    [fail] pec-006:no-redeclaration — redefinitions=0 (none in the claim layer or the contract); target-missing: the contract module packages/quay/src/semantic/graph/contract/DOES-NOT-EXIST.graph-contract.ts is not present (expected at /data/home/yale/work/quay-worktrees/gap-pec-checkers-pin-pre-move-import-specifiers/packages/quay/src/semantic/graph/contract/DOES-NOT-EXIST.graph-contract.ts) — the checker's target constant and the code layout disagree; this is NOT "the claim layer does not import the contract" (401ms)
summary: arms=18 pass=17 fail=1 not-evaluated=0 (blocking=0)
verdict: fail (exit 1)
EXIT=1
```

恢复后（判据文件 sha256 前后一致 `9b7c7be6…`）：

```
    [pass] pec-006:no-redeclaration — … imports packages/quay/src/semantic/graph/contract/graph-contract.ts via ./contract/graph-contract.ts@L35 (value), ./contract/graph-contract.ts@L46 (type) — matched on the resolved target, not the spelling (389ms)
summary: arms=18 pass=18 fail=0 not-evaluated=0 (blocking=0)
verdict: pass (exit 0)
EXIT=0
```

两种失败**取值不同**（不是同一句话换措辞）：AC4 的红读数里没有 `target-missing`（见下），
且新测试对此有 `assert.notEqual(absentOnDisk.detail, moduleViolation.detail)`。

### AC4 — 负臂仍在（反证第二方向）

把 `claim-residual.ts` 的两条契约 import 指向同目录本地副本 `graph-contract.local-copy.ts`
（内容 `export * from "./contract/graph-contract.ts";` —— 模块仍能加载，只是不再直接 import 共享契约）：

```
45:} from "./graph-contract.local-copy.ts";
57:} from "./graph-contract.local-copy.ts";
    [fail] pec-006:no-redeclaration — redefinitions=0 (none in the claim layer or the contract); packages/quay/src/semantic/graph/claim-residual.ts has no import edge that RESOLVES to packages/quay/src/semantic/graph/contract/graph-contract.ts (relative imports seen: ../../kernel/plain-record.ts@L64→packages/quay/src/kernel/plain-record.ts, ./graph-store.ts@L65→packages/quay/src/semantic/graph/graph-store.ts, ./graph-store.ts@L58→packages/quay/src/semantic/graph/graph-store.ts) — the claim layer must import the graph vocabulary, not restate it (427ms)
summary: arms=18 pass=17 fail=1 not-evaluated=0 (blocking=0)
verdict: fail (exit 1)
EXIT=1
```

恢复（`claim-residual.ts` sha256 前后一致、临时副本已删，`git status` 只剩本任务的两个文件）后：

```
    [pass] pec-006:no-redeclaration — … imports packages/quay/src/semantic/graph/contract/graph-contract.ts via ./contract/graph-contract.ts@L35 (value), ./contract/graph-contract.ts@L46 (type) — matched on the resolved target, not the spelling (407ms)
summary: arms=18 pass=18 fail=0 not-evaluated=0 (blocking=0)
verdict: pass (exit 0)
EXIT=0
```

### AC5 — 未靠削弱断言转绿

`git diff` 的删除行（全部 5 行，逐字）：

```
-const CLAIM_REL = "packages/quay/src/semantic/graph/claim-residual.ts";
-const CONTRACT_REL = "packages/quay/src/semantic/graph/contract/graph-contract.ts";
-  if (!/from "\.\/graph-contract\.ts"/.test(source)) {
-    return { state: STATE.FAIL, detail: `${CLAIM_REL} does not import ./graph-contract.ts` };
-    detail: `redefinitions=${findings.length} (none in the claim layer or the contract); imports graph-contract.ts`,
```

- 没有删除任何 `arm(` 注册。前后计数相等：`grep -c 'arm("pec-006:'` = **9 → 9**，`arm("pec-007:` = **9 → 9**。
- 没有把既有 `FAIL` 分支改成 `NOT_EVALUATED`：新增的唯一 `STATE.NOT_EVALUATED` 是**新分支**——
  `git ls-files` 枚举失败 ⇒ 判据没看（该分支 `blocking` 默认 true ⇒ exit 3，⛔ 不是 pass）。
  语义断言（「这一层 import 共享契约」）一个字未改，只换了测量方式。

### AC6 — 同载体其它适用点已查（本任务范围外，不重复实现）

```
$ grep -rn '"\(\\.\.\?/\)[^"]*\.ts"' scripts/analysis/pec-*.mjs | grep -c 'graph-contract\|kernel/\|semantic-fingerprint'
11
```

命中分布（按文件）：`pec-002-graph-contract.mjs` 1 / `pec-003-005-graph-history.mjs` 7 /
`pec-006-007-residual-decision.mjs` 1 / `pec-008-009-projection-scale.mjs` 2。前 3 条原文：

```
scripts/analysis/pec-002-graph-contract.mjs:63:import * as G from "../../packages/quay/src/semantic/graph/contract/graph-contract.ts";
scripts/analysis/pec-003-005-graph-history.mjs:52:import * as G from "../../packages/quay/src/semantic/graph/contract/graph-contract.ts";
scripts/analysis/pec-003-005-graph-history.mjs:842:    spec === "./graph-contract.ts" ||
```

本文件那 1 条是**真实 import 语句**（第 82 行，已随 `4fafa8377` 更新），不是断言。其余 10 条落在上表
#2-#9 的两份判据（`pec-003-005` 7 条、`pec-008-009` 2 条），归属 AC-1090 在飞载体
`gap-pec-import-boundary-arm-layout-literal` 与待立案的 AC-1092 载体 —— **本任务不改**。

### AC7 — 执行判据的测试（DoD 第 3 条）

```
$ node --test plugin/test/pec-checker-specifier-resolution.test.mjs
✔ the PEC-006/007 judge runs green: --check exits 0 and reports no failing arm (617.606416ms)
✔ the real claim layer's contract import is found by resolver, and the edge is reported (13.313238ms)
✔ the judgment is the RESOLVED target, not the spelling: a .js-extension specifier resolves to the same node (8.165287ms)
✔ negative: the pre-move literal (the 4fafa8377 spelling) no longer resolves ⇒ the arm fails (5.925842ms)
✔ negative: a source with the contract import removed entirely ⇒ the arm fails for the module, not for the checker (7.042965ms)
✔ target-missing: a contract module the resolver cannot see is reported as target-missing, with the expected path (7.580125ms)
ℹ tests 6 / ℹ pass 6 / ℹ fail 0
```

测试内实际执行判据的语句（不是回显 fixture）：

```
const run = spawnSync(process.execPath, [CHECKER, "--check"], { cwd: REPO_ROOT, encoding: "utf8", timeout: 120_000 });
assert.equal(run.status, 0, …);
assert.ok(!/^\s*\[fail\]/m.test(stdout), …);
assert.match(stdout, /\[pass\] pec-006:no-redeclaration/, …);
assert.match(stdout, /^summary: .*\bfail=0\b/m);
assert.match(stdout, /^verdict: pass/m);
```

负向断言：`negative: the pre-move literal …` 断言 `state === "fail"` 且 detail 不含 `target-missing`；
`negative: … import removed entirely` 同；`target-missing: …` 断言两种失败取值可区分
（`assert.notEqual(absentOnDisk.detail, moduleViolation.detail)`）。

### AC8 — scoped gate

```
$ bash scripts/test.sh --for-task gap-pec-checkers-pin-pre-move-import-specifiers --allow-thin
  … scoped static checks 全 PASS（含 `PASS — valueSccs=0 ≤ 0 …`、`PASS: no delta reference is in the dead set`）…
  ℹ tests 6 / ℹ pass 6 / ℹ fail 0
  SCOPED_GATE_EXIT=0
```

**同一命令不加 `--allow-thin` 时 exit 1，原因是选择器守卫、不是红测试**：
`scripts/test.sh: --for-task … — test-selection-thin (selector exit 1); re-run with --allow-thin to suppress`
（3 个 Touches 条目里只有测试文件映射到用例，另两个是判据脚本与本任务体）。驱动/fan-in 跑的就是
`--allow-thin` 这一形态。

### AC9 — 改动面

```
$ git diff --stat develop...HEAD
 plugin/scripts/scan-scope-declarations.json        |   1 +
 .../test/pec-checker-specifier-resolution.test.mjs | 122 +++++++++++++++++++++
 scripts/analysis/pec-006-007-residual-decision.mjs |  72 +++++++++++-
 3 files changed, 189 insertions(+), 6 deletions(-)
$ git diff --name-only develop...HEAD | grep -c '^packages/'
0
$ git diff --name-only develop...HEAD | grep -c 'pec-003-005\|pec-008-009'
0
```

无 `packages/**` 改动，无另两份判据改动；本任务体 `tasks/…md` 由 ABI 写面提交，
不在分支 diff 内。第三行（`scan-scope-declarations.json`，+1 行）是基线修复，见下节。

### 基线红修复（pre-existing develop red — 落地前置）

上一轮 exited-not-landed 的唯一原因**不是本任务的红**，而是 `plugin/test/select-tests-for-touches.test.mjs` 的
AC3 `--scan-scope-audit`。三份输入在 develop 与本分支**逐字节相同**，所以该红在 develop 上已经存在；
fan-in 之所以判成 `changed-assertion`（HARD RED），是因为断言文本里带着 `root=<绝对路径>` 一行：

```
$ git rev-parse develop:<file>   vs   HEAD:<file>
plugin/test/gap-routine-semantic-dedup-scan-readtext-three-copies-of-readfileornull.test.mjs
  develop=f42c1da7101e067a40a17caaae2411f3121b8cc9  HEAD=f42c1da7101e067a40a17caaae2411f3121b8cc9
plugin/scripts/scan-scope-declarations.json
  develop=1ef4f6a9f1d977f8d7391c918b39eeeb4e5ea73e  HEAD=1ef4f6a9f1d977f8d7391c918b39eeeb4e5ea73e
plugin/scripts/select-tests-for-touches.ts
  develop=f6f984933923dff039d3324c0d6f497be4630d94  HEAD=f6f984933923dff039d3324c0d6f497be4630d94
```

成因：`3046ee241`（2026-12-28 20:02 +0800，`test: ratchet for the read-UTF-8-or-null body`）加入了这个 ratchet，
**没有**把它加进 `plugin/scripts/scan-scope-declarations.json`。它 `fs.readdirSync(SCRIPTS_DIR)`（:46）扫
`plugin/scripts/`，AC1 断言的是 family-wide 属性 ⇒ 它属于 `declarations`，不属于 `exemptions`
（exempt 的语义是 fixture 拷贝 / 冻结数据 / 单条查找，声明成 exempt 会说假话）。

修复前（本工作树逐字）：

```
$ node --no-warnings --experimental-strip-types plugin/scripts/select-tests-for-touches.ts --scan-scope-audit ; echo AUDIT_EXIT=$?
detected scan-type tests: 57
declared: 52
exempt: 4
unclassified: 1
unclassified (first 1):
  plugin/test/gap-routine-semantic-dedup-scan-readtext-three-copies-of-readfileornull.test.mjs
FAIL: declared (52) + exempt (4) != detected (57)
AUDIT_EXIT=1
```

修复（一行声明）后：

```
detected scan-type tests: 57
declared: 53
exempt: 4
unclassified: 0
OK: every scan-type test is declared or exempt
AUDIT_EXIT=0
$ node --test plugin/test/select-tests-for-touches.test.mjs
ℹ tests 35 / ℹ pass 35 / ℹ fail 0
```

⛔ **没有削弱任何断言**：只补一行数据。detector 未改、该测试没有被移进 `exemptions`、
`select-tests-for-touches.ts` 与 develop 逐字节相同（sha 见上）。

### ADR-007 暗轴记录

- L_D archguard: cycles=0 (scopes 20cac347 plugin/scripts + 9451bdf8 plugin/test, evaluated=true, maxScc=1, staleness=fresh @379215a70724)

## Touches

- scripts/analysis/pec-006-007-residual-decision.mjs
- plugin/test/pec-checker-specifier-resolution.test.mjs
- plugin/scripts/scan-scope-declarations.json
- tasks/gap-pec-checkers-pin-pre-move-import-specifiers.md

## Blocker

**2026-12-28T15:23:33.321Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: audit must be clean: [baseline A/B: HARD RED (changed-assertion) — the task's red set is NOT a subset of the develop baseline red set: added=- changed=plugin/test/select-tests-for-touches.test.mjs]
- 处置（本轮）：该红是 develop 上已存在的基线红（三份输入逐字节相同），已按「基线红修复」节补一行声明修好；本任务自身的 9 条 AC 读数仍为真。
- run_id：wk-prod-anchor
- session_id：bd281cc6-4474-46d4-bd54-8b9d73622cc5
